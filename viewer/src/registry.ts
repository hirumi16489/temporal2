import { WorkflowDiagrams as mailboxDiagrams } from '../../src/mailbox/presentation/workflow-descriptors';
import { createDiagramRegistry } from '../../src/platform/visualization/index';
// Viewer composition point: teams publish their descriptors; no workflow implementation imports.
export const WorkflowDiagrams = createDiagramRegistry(mailboxDiagrams);
