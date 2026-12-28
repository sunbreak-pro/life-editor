// SectionId is derived from the section registry (SSOT) — see
// shared/src/sections.ts. Re-exported here because CLAUDE.md §3.2 documents
// `types/todoTree.ts::SectionId` as the canonical reference. The set itself is
// listed ONCE, in the registry — this comment used to name the members and was
// left describing a line-up two retirements out of date, so it no longer does
// (CLAUDE.md §0, 数値の非複製原則).
export type { SectionId } from "../sections";

// life-tags S3 (2026-07-11 #225): the Todos domain no longer has a folder
// node type — status = DONE succeeded folder-grouping (S1), and calendars
// rebound to tags (S2). TodoNodeType is now single-valued; the DB columns
// (task_type / folder_type / original_parent_id) survive for rollback and
// legacy-row detection (see todoMapper + SupabaseDataService fetch filter),
// but they no longer surface as TodoNode fields. The Notes side followed in
// #375 (NoteNodeType is single-valued too), so the interim asymmetry is gone.
export type TodoNodeType = "task";
// #873 (2026-08-16, D-20260815-materials-1 = B): a todo is either done or it
// is not — the middle "IN_PROGRESS" value is retired from the domain, not just
// from the UI. The DB CHECK still accepts the legacy value (no DDL), so rows
// written before this change keep it; `todoMapper.toStatus` folds them into
// NOT_STARTED on read, the same way `toNodeType` folds the legacy "folder".
export type TodoStatus = "NOT_STARTED" | "DONE";

export interface TodoNode {
  id: string;
  type: TodoNodeType;
  title: string;
  parentId: string | null;
  order: number;
  status?: TodoStatus;
  isExpanded?: boolean;
  isDeleted?: boolean;
  deletedAt?: string;
  createdAt: string;
  completedAt?: string;
  scheduledAt?: string;
  scheduledEndAt?: string;
  isAllDay?: boolean;
  content?: string;
  color?: string;
  icon?: string;
  timeMemo?: string;
  updatedAt?: string;
  priority?: 1 | 2 | 3 | 4 | null;
  reminderEnabled?: boolean;
  reminderOffset?: number;
  /**
   * Its place among the todos linked to no goal on the timechart (#3213,
   * 0048), given by hand; absent when never arranged, and null in an update
   * that takes it back. `order` stays the todo list's own.
   */
  chartOrder?: number | null;
}
