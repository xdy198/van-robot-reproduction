// Seed of scenario k of a group. With base seed 0 these are the scenarios of tests/check_simulator.mjs.
export const scenarioSeed = (groupSeed, k, base = 0) => groupSeed * 1000 + k + base * 1000003;
