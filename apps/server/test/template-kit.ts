import type { Template } from '../src/checking.ts';
import type { Project } from '../src/project.ts';

/** A project’s template, to draw one page with in a test. Wiblet itself never loads one where its passwords are. */
export const templateOf = async (p: Project) => await import(`data:text/javascript;base64,${Buffer.from(p.code).toString('base64')}`) as Template;
