/**
 * A game system's grid rules for engine tests: no cutting corners, rubble, a cell four are
 * standing in and one whose things take two of its places cost double on a Personal Scale map,
 * and nobody dashes into a crowd.
 */
import type { GridRules } from '../types/system/info.ts'

export const TEST_GRID: GridRules = {
  cutsCorners: false,
  difficultCost: 2,
  difficultTerrain: ['rubble'],
  crowdedAt: { personal: 4 },
  clutteredAt: { personal: 2 },
  dashesThroughCrowds: false,
  squeezes: true,
}
