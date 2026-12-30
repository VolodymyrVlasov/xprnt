import { HELP as SECTIONS, type HelpTopic } from './content'
import { GUIDES } from './guides'

/** every topic of «Довідка»: the sections of the program and the guides of the modules */
export const HELP: Record<string, HelpTopic> = { ...SECTIONS, ...GUIDES }
