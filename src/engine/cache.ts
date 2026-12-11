/**
 * A small direct-mapped data cache model for the program bench (game designer review #5): it
 * watches the CPU's data reads and writes (not instruction fetches) and counts hits and misses,
 * so a World 6 player can watch a cache work instead of only computing one. It changes no value
 * the program reads: memory is still the truth, the cache only counts.
 */
export interface CacheConfig {
  /** Number of lines (a power of 2). */
  lines: number;
  /** Bytes per line (a power of 2). */
  block: number;
  /**
   * Cycles the CPU waits for RAM on each miss (architect review 2026-12-10 #2). The grader adds
   * misses × penalty to a case's cycles, so a program with fewer misses really runs faster.
   */
  penalty?: number;
}

export interface CacheAccess {
  addr: number;
  line: number;
  tag: number;
  hit: boolean;
  write: boolean;
}

export interface CacheView {
  config: CacheConfig;
  hits: number;
  misses: number;
  /** The tag each line holds, or null while it is empty. */
  tags: (number | null)[];
  last: CacheAccess | null;
}

export class DataCache {
  readonly config: CacheConfig;
  private tags: (number | null)[];
  private hits = 0;
  private misses = 0;
  private last: CacheAccess | null = null;

  constructor(config: CacheConfig) {
    this.config = config;
    this.tags = Array.from({ length: config.lines }, () => null);
  }

  /** One access: a miss loads the line (write-allocate). */
  access(addr: number, write: boolean): CacheAccess {
    const blockNo = Math.floor(addr / this.config.block);
    const line = blockNo % this.config.lines;
    const tag = Math.floor(blockNo / this.config.lines);
    const hit = this.tags[line] === tag;
    if (hit) this.hits++;
    else {
      this.misses++;
      this.tags[line] = tag;
    }
    this.last = { addr, line, tag, hit, write };
    return this.last;
  }

  snapshot(): CacheView {
    return {
      config: this.config,
      hits: this.hits,
      misses: this.misses,
      tags: this.tags.slice(),
      last: this.last,
    };
  }

  restore(v: CacheView): void {
    this.hits = v.hits;
    this.misses = v.misses;
    this.tags = v.tags.slice();
    this.last = v.last;
  }
}
