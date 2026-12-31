import { HELP as SECTIONS, type HelpTopic } from './content'
import { GUIDES } from './guides'
import { SCENARIOS } from './scenarios'

/** every topic of «Довідка»: the sections of the program, the scenarios and the guides of the modules */
export const HELP: Record<string, HelpTopic> = { ...SECTIONS, ...SCENARIOS, ...GUIDES }
