// Provision a basketball scoring sandbox on production: a demo scorer login, a fictional competition with two teams and
// rosters, and one scheduled fixture with no Game row yet, so the live console shows "Start game" and the tester drives the
// clock, scoring and statistician engines through a full match.
//
//   DATABASE_URL=<migrate env> node --conditions=react-server --import tsx scripts/demo-basketball-sandbox.ts
//
// Idempotent: user is upserted, competition/season/clubs/players are find-or-create, and the sandbox fixture is recreated with
// that Game deleted so a re-run hands the tester a fresh, not-started match.

import { hash } from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { withOrganizationContext } from "@/lib/tenant-context";

const ORG_ID = process.env.DEMO_ORG_ID ?? "cmt4odhgn0000wokk8fbwr6ro"; // Neon Ultra Basketball League
const EMAIL = process.env.DEMO_EMAIL ?? "scorer.demo@neonultra.ng";
const PASSWORD = process.env.DEMO_PASSWORD ?? "HoopsDemo#2026";
const DISPLAY_NAME = "Demo Scorer";
const COMPETITION_SLUG = "scorer-sandbox";
const COMPETITION_NAME = "Scorer Sandbox — Basketball";
const SEASON_NAME = "Scorer Sandbox 2026";
const DIVISION_SLUG = "open";
const VENUE_NAME = "Scorer Sandbox Court (Demo)";
const FIXTURE_LABEL = "sandbox-fixture";

type RosterPlayer = { first: string; last: string; position: string; jersey: number; heightCm: number; weightKg: number };

const TEAMS: { name: string; shortName: string; primaryColor: string; roster: RosterPlayer[] }[] = [
  {
    name: "Kensington Kings",
    shortName: "KINGS",
    primaryColor: "#1F6FEB",
    roster: [
      { first: "Andre", last: "Worrell", position: "PG", jersey: 0, heightCm: 183, weightKg: 78 },
      { first: "Kemar", last: "Bascombe", position: "SG", jersey: 3, heightCm: 190, weightKg: 84 },
      { first: "Tyrell", last: "Brathwaite", position: "SF", jersey: 7, heightCm: 196, weightKg: 90 },
      { first: "Rashad", last: "Alleyne", position: "PF", jersey: 11, heightCm: 201, weightKg: 96 },
      { first: "Deon", last: "Holder", position: "C", jersey: 21, heightCm: 206, weightKg: 105 },
      { first: "Jabar", last: "Cumberbatch", position: "PG", jersey: 1, heightCm: 181, weightKg: 76 },
      { first: "Shaquille", last: "Proverbs", position: "SG", jersey: 5, heightCm: 188, weightKg: 82 },
      { first: "Omari", last: "Griffith", position: "SF", jersey: 9, heightCm: 198, weightKg: 91 },
      { first: "Kevon", last: "Bovell", position: "PF", jersey: 14, heightCm: 203, weightKg: 98 },
      { first: "Ronaldo", last: "Straker", position: "C", jersey: 23, heightCm: 208, weightKg: 108 },
    ],
  },
  {
    name: "Holetown Heat",
    shortName: "HEAT",
    primaryColor: "#E8590C",
    roster: [
      { first: "Jamal", last: "Skeete", position: "PG", jersey: 2, heightCm: 184, weightKg: 79 },
      { first: "Akeem", last: "Niles", position: "SG", jersey: 6, heightCm: 189, weightKg: 83 },
      { first: "Dwayne", last: "Husbands", position: "SF", jersey: 8, heightCm: 195, weightKg: 89 },
      { first: "Shane", last: "Mascoll", position: "PF", jersey: 12, heightCm: 202, weightKg: 97 },
      { first: "Corey", last: "Leacock", position: "C", jersey: 32, heightCm: 207, weightKg: 106 },
      { first: "Kofi", last: "Beckles", position: "PG", jersey: 4, heightCm: 180, weightKg: 75 },
      { first: "Jason", last: "Yearwood", position: "SG", jersey: 10, heightCm: 187, weightKg: 81 },
      { first: "Marlon", last: "Forde", position: "SF", jersey: 15, heightCm: 197, weightKg: 92 },
      { first: "Elijah", last: "Gittens", position: "PF", jersey: 17, heightCm: 200, weightKg: 95 },
      { first: "Terrance", last: "Layne", position: "C", jersey: 33, heightCm: 209, weightKg: 110 },
    ],
  },
];

async function main() {
  // 1. Demo scorer account. Recreated each run (sessionVersion bumped) so a leaked old password stops working.
  const passwordHash = await hash(PASSWORD, 10);
  const user = await prisma.user.upsert({
    where: { email: EMAIL },
    create: {
      name: DISPLAY_NAME,
      email: EMAIL,
      passwordHash,
      emailVerified: new Date(),
      role: "SCOREKEEPER",
      isActive: true,
    },
    update: {
      name: DISPLAY_NAME,
      passwordHash,
      emailVerified: new Date(),
      role: "SCOREKEEPER",
      isActive: true,
      sessionVersion: { increment: 1 },
    },
    select: { id: true },
  });

  const result = await withOrganizationContext(ORG_ID, async (tx) => {
    const admin = await tx.user.findFirst({ where: { email: "admin@neonultra.ng" }, select: { id: true } });

    // Org-scoped SCOREKEEPER role: game:operate + game:record-stats + stats:view.
    const roleExisting = await tx.userRoleAssignment.findFirst({
      where: { userId: user.id, role: "SCOREKEEPER", organizationId: ORG_ID },
      select: { id: true },
    });
    if (roleExisting) {
      await tx.userRoleAssignment.update({ where: { id: roleExisting.id }, data: { revokedAt: null } });
    } else {
      await tx.userRoleAssignment.create({
        data: {
          userId: user.id,
          role: "SCOREKEEPER",
          organizationId: ORG_ID,
          grantedById: admin?.id ?? null,
        },
      });
    }

    // Competition-scoped GAME_CONTROLLER grant so the tester can also confirm the final result in the sandbox only.
    const sport = await tx.sport.findUniqueOrThrow({ where: { slug: "basketball" }, select: { id: true } });

    const competition =
      (await tx.competition.findUnique({
        where: { organizationId_slug: { organizationId: ORG_ID, slug: COMPETITION_SLUG } },
        select: { id: true },
      })) ??
      (await tx.competition.create({
        data: {
          organizationId: ORG_ID,
          sportId: sport.id,
          name: COMPETITION_NAME,
          slug: COMPETITION_SLUG,
          description: "Fictional basketball match for scoring and statistics engine testing.",
        },
        select: { id: true },
      }));

    const grantExisting = await tx.gameControlGrant.findFirst({
      where: { userId: user.id, organizationId: ORG_ID, competitionId: competition.id, revokedAt: null },
      select: { id: true },
    });
    if (!grantExisting) {
      await tx.gameControlGrant.create({
        data: {
          organizationId: ORG_ID,
          userId: user.id,
          role: "GAME_CONTROLLER",
          competitionId: competition.id,
          grantedById: admin?.id ?? null,
        },
      });
    }

    const division =
      (await tx.division.findUnique({
        where: { competitionId_slug: { competitionId: competition.id, slug: DIVISION_SLUG } },
        select: { id: true },
      })) ??
      (await tx.division.create({
        data: { organizationId: ORG_ID, competitionId: competition.id, name: "Open", slug: DIVISION_SLUG },
        select: { id: true },
      }));

    const season =
      (await tx.season.findUnique({
        where: { competitionId_name: { competitionId: competition.id, name: SEASON_NAME } },
        select: { id: true, status: true },
      })) ??
      (await tx.season.create({
        data: {
          organizationId: ORG_ID,
          competitionId: competition.id,
          name: SEASON_NAME,
          startDate: new Date(),
          endDate: new Date(Date.now() + 90 * 86_400_000),
          status: "ACTIVE",
        },
        select: { id: true, status: true },
      }));
    if (season.status !== "ACTIVE") {
      await tx.season.update({ where: { id: season.id }, data: { status: "ACTIVE" } });
    }

    const venue =
      (await tx.venue.findFirst({
        where: { organizationId: ORG_ID, name: VENUE_NAME },
        select: { id: true },
      })) ??
      (await tx.venue.create({
        data: {
          organizationId: ORG_ID,
          name: VENUE_NAME,
          address: "Demo Court, Sandbox Road",
          city: "Bridgetown",
          capacity: 500,
        },
        select: { id: true },
      }));

    const sides: { id: string; name: string; shortName: string }[] = [];
    for (const team of TEAMS) {
      const club =
        (await tx.club.findUnique({
          where: { organizationId_name: { organizationId: ORG_ID, name: team.name } },
          select: { id: true },
        })) ??
        (await tx.club.create({
          data: {
            organizationId: ORG_ID,
            sportId: sport.id,
            name: team.name,
            shortName: team.shortName,
            primaryColor: team.primaryColor,
          },
          select: { id: true },
        }));

      const seasonClub =
        (await tx.seasonClub.findFirst({
          where: { organizationId: ORG_ID, seasonId: season.id, clubId: club.id, divisionId: division.id },
          select: { id: true },
        })) ??
        (await tx.seasonClub.create({
          data: { organizationId: ORG_ID, seasonId: season.id, clubId: club.id, divisionId: division.id },
          select: { id: true },
        }));

      for (const entry of team.roster) {
        const existingPlayer = await tx.player.findFirst({
          where: { seasonClubId: seasonClub.id, jerseyNumber: entry.jersey },
          select: { id: true },
        });
        if (existingPlayer) continue;
        const athlete = await tx.athlete.create({
          data: {
            organizationId: ORG_ID,
            firstName: entry.first,
            lastName: entry.last,
            gender: "MALE",
            dateOfBirth: new Date("2000-05-15"),
            dominantHand: "RIGHT",
            nationality: "Barbados",
          },
          select: { id: true },
        });
        await tx.player.create({
          data: {
            organizationId: ORG_ID,
            athleteId: athlete.id,
            seasonId: season.id,
            seasonClubId: seasonClub.id,
            position: entry.position,
            heightCm: entry.heightCm,
            weightKg: entry.weightKg,
            jerseyNumber: entry.jersey,
            status: "REGISTERED",
          },
        });
      }

      sides.push({ id: seasonClub.id, name: team.name, shortName: team.shortName });
    }

    // Recreate the sandbox fixture cleanly each run: delete the previous one (its Game cascades) and create a fresh scheduled
    // fixture with no Game row, so the console shows "Start game" rather than a resumed one.
    const oldFixtures = await tx.fixture.findMany({
      where: {
        organizationId: ORG_ID,
        divisionId: division.id,
        homeSeasonClubId: { in: sides.map((s) => s.id) },
        awaySeasonClubId: { in: sides.map((s) => s.id) },
      },
      select: { id: true },
    });
    for (const old of oldFixtures) {
      await tx.fixture.delete({ where: { id: old.id } });
    }

    const fixture = await tx.fixture.create({
      data: {
        organizationId: ORG_ID,
        seasonId: season.id,
        divisionId: division.id,
        venueId: venue.id,
        scheduledAt: new Date(),
        status: "SCHEDULED",
        homeSeasonClubId: sides[0].id,
        awaySeasonClubId: sides[1].id,
      },
      select: { id: true },
    });

    return {
      fixtureId: fixture.id,
      home: sides[0].name,
      away: sides[1].name,
      competitionId: competition.id,
      seasonId: season.id,
      venueId: venue.id,
    };
  });

  console.log(JSON.stringify({
    ok: true,
    email: EMAIL,
    password: PASSWORD,
    org: ORG_ID,
    competition: COMPETITION_NAME,
    ...result,
    liveUrl: `https://app.neonultra.ng/games/${result.fixtureId}/live`,
    statsUrl: `https://app.neonultra.ng/games/${result.fixtureId}/stats/live`,
    fixture: FIXTURE_LABEL,
  }, null, 2));

  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
