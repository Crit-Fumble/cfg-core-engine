/**
 * How much of a square is cut off from a point: the share of lines, 0 to 1, that what blocks sight cuts off, and the share
 * that other creatures' bodies do, each by itself, for a game system to weigh each as its rules say.
 */
export type Cover = { blocked: number; bodies: number }
