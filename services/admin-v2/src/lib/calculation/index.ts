// Calculation engine of the product constructor — plain TS, no React, no MSW (to be moved to calculator-service).
export { CalcError, checkCode, Closure, DEFAULT_LIMITS, Native, plain, runCode, suggest, type Limits, type RunOptions, type RunResult, type Value } from './interpreter'
export { contour, itemsOnSheet, METHOD_NAMES, placeGrid, placeOnSheet, realMethods, type Placement, type Meta, type MethodContext, type Methods, type RollMeta } from './methods'
export { checkNumbers, priceResult, type PriceGroup, type PriceGroups, type PriceList, type PriceMap, type Priceable, type ResultRow } from './pricing'
export { calculate, type CalcIssue, type CalcOutput, type CalculateOptions } from './run'
