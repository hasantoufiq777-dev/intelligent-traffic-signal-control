// Priority order of a junction's roads, as the signal controller decides it.
//
// Queue levelling (sim/controllers/leveling.py, _next_serving): roads with cars waiting and a free
// road ahead come first; among them, the most cars waiting; ties go to the longest single wait.
// Dynamic mode: the highest score first, ties to the longest single wait.
// A closed road (incident) has no rank value and comes last.

/** Sort key pieces for one road: [eligible first, value, longest wait]. */
function key(road, level) {
  const closed = road.down_status === 'closed';
  const value = closed ? 0 : Number(road.score ?? 0);
  const eligible = level ? (value > 0 && road.down_status !== 'blocked' ? 1 : 0) : 0;
  return [eligible, value, Number(road.max_wait_s ?? 0)];
}

/** { N: 1, E: 2, ... }: each road's position in the controller's priority order (1 = served next). */
export function rankRoads(dyn) {
  const roads = dyn?.roads || {};
  const level = dyn?.mode === 'level';
  const order = Object.keys(roads).sort((a, b) => {
    const ka = key(roads[a], level);
    const kb = key(roads[b], level);
    for (let i = 0; i < ka.length; i += 1) if (kb[i] !== ka[i]) return kb[i] - ka[i];
    return 0;
  });
  return Object.fromEntries(order.map((d, i) => [d, i + 1]));
}
