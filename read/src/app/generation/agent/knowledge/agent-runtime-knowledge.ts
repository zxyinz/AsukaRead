import { Failure, Success, type Result } from '../../../common/result';

export enum AgentKnowledgeKind {
  MEMORY = 'memory',
  NOTE = 'note',
}

export interface AgentKnowledgeEntry {
  uuid: string;
  kind: AgentKnowledgeKind;
  content: string;
  updated_at: number;
}

export interface AgentKnowledgeSnapshot {
  memories: AgentKnowledgeEntry[];
  notes: AgentKnowledgeEntry[];
}

export class AgentKnowledge {
  private readonly memories: AgentKnowledgeEntry[] = [];
  private readonly notes: AgentKnowledgeEntry[] = [];

  private Entries(kind: AgentKnowledgeKind): AgentKnowledgeEntry[] {
    return kind === AgentKnowledgeKind.MEMORY ? this.memories : this.notes;
  }

  Snapshot(): AgentKnowledgeSnapshot {
    return structuredClone({ memories: this.memories, notes: this.notes });
  }

  /** 分支拥有独立条目标识，保留来源时间和内容。 */
  Fork(): AgentKnowledge {
    const branch = new AgentKnowledge();
    for (const kind of Object.values(AgentKnowledgeKind)) {
      for (const entry of this.Entries(kind)) {
        branch.Entries(kind).push({ ...entry, uuid: crypto.randomUUID() });
      }
    }
    return branch;
  }

  /** 合并分支中的新增内容，保留当前记录。 */
  ApplyingChanges(incoming: AgentKnowledgeSnapshot): void {
    const ids = new Set([...this.memories, ...this.notes].map((entry) => entry.uuid));
    for (const kind of Object.values(AgentKnowledgeKind)) {
      const entries = this.Entries(kind);
      const additions = kind === AgentKnowledgeKind.MEMORY ? incoming.memories : incoming.notes;
      const contents = new Set(entries.map((entry) => entry.content));
      for (const item of additions) {
        if (contents.has(item.content)) {
          continue;
        }
        const uuid = ids.has(item.uuid) ? crypto.randomUUID() : item.uuid;
        ids.add(uuid);
        contents.add(item.content);
        entries.push({ ...item, uuid });
      }
    }
  }

  Replace(snapshot: AgentKnowledgeSnapshot): void {
    this.memories.length = 0;
    this.notes.length = 0;
    this.memories.push(...structuredClone(snapshot.memories));
    this.notes.push(...structuredClone(snapshot.notes));
  }

  Save(kind: AgentKnowledgeKind, content: string): Result<AgentKnowledgeEntry> {
    if (!content.trim()) {
      return Failure('Knowledge content is empty.');
    }
    const entries = this.Entries(kind);
    const existing = entries.find((entry) => entry.content === content);
    if (existing) {
      return Success({ ...existing });
    }
    const entry = { uuid: crypto.randomUUID(), kind, content, updated_at: Date.now() };
    entries.push(entry);
    return Success({ ...entry });
  }

  Clear(kind: AgentKnowledgeKind): void {
    this.Entries(kind).length = 0;
  }
}
