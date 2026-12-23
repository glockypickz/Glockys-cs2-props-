// Final scores from the last 45 days for the game simulator: [home, away, home score, away score]. Two requests, kept for 3 hours.
const DAY = 864e5, iso = (t) => new Date(t).toISOString().slice(0, 10);
export const pastScores = async (get, P, now) => (await pastGames(get, P, now)).map((g) => [g.home_team, g.away_team, Number(g.home_score), Number(g.away_score)]);
export async function pastGames(get, P, now) {
  const two = await Promise.all([[22, 0], [45, 23]].map(([a, b]) => get(P + "/scores?" + new URLSearchParams({ date_from: iso(now - a * DAY), date_to: iso(now - b * DAY) }), 10800))), seen = new Set();
  return two.flatMap((x) => (Array.isArray(x) ? x : [])).filter((g) => g.status === "final" && g.home_score != null && g.away_score != null && !/pre|star/i.test(g.season_type || "") && !seen.has(g.id) && seen.add(g.id));
}
