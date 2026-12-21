import { solveRecipe, type SolveOptions } from '@/lib/paint/solveRecipe'
import { getSolverWorker, resetSolverWorker, withTimeout, WorkerTimeoutError } from '@/lib/workers'

/** Always whole parts: a percentage can't be measured with a palette knife. */
export async function solvePaint(hex: string, paletteOptions?: SolveOptions) {
  const options: SolveOptions = { ...paletteOptions, alwaysParts: true }
  try {
    return await withTimeout(getSolverWorker().solveRecipe(hex, options), 5000, 'Solver worker')
  } catch (error) {
    if (error instanceof WorkerTimeoutError) resetSolverWorker()
    return solveRecipe(hex, options)
  }
}
