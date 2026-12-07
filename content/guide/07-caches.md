---
id: caches
title: Caches and the memory hierarchy
levels: [L19]
sources:
  - 'D. A. Patterson and J. L. Hennessy, Computer Organization and Design: The Hardware/Software Interface, RISC-V Edition, 2nd edition. Morgan Kaufmann, 2021. Chapter 5, "Large and Fast: Exploiting Memory Hierarchy".'
  - 'R. E. Bryant and D. R. O''Hallaron, Computer Systems: A Programmer''s Perspective, 3rd edition. Pearson, 2016. Chapter 6, "The Memory Hierarchy", and Chapter 9, "Virtual Memory".'
  - 'J. L. Hennessy and D. A. Patterson, Computer Architecture: A Quantitative Approach, 6th edition. Morgan Kaufmann, 2019. Chapter 2, "Memory Hierarchy Design", and Appendix B, "Review of Memory Hierarchy".'
  - 'M. S. Papamarcos and J. H. Patel, "A Low-Overhead Coherence Solution for Multiprocessors with Private Cache Memories", Proceedings of ISCA, 1984 (the MESI protocol).'
---

## The memory wall

A core can start an instruction every fraction of a nanosecond, but a DRAM access takes tens of
nanoseconds: hundreds of cycles. This gap is the [[memory wall]]. The answer is a
[[memory hierarchy]]: small, fast memories near the core keep copies of the data in use, and
larger, slower ones sit behind them.

It works because programs have [[locality]]. [[Temporal locality]]: data used now is used again
soon. [[Spatial locality]]: data next to it is used soon.

## How a cache finds data

A [[cache]] moves data in blocks called [[cache line]]s. An address splits into a [[tag]], an
[[index]] and a [[line offset]] ({{L19-split}}). The index picks the line; the stored tag says
which block is in it; the offset picks the byte. A [[valid bit]] says the line holds real data. A
[[hit]] needs a valid line with a matching tag ({{L19-hit}}); anything else is a [[miss]].

In a [[direct-mapped]] cache each block has exactly one possible line. In a [[set-associative]]
cache it can use any [[way]] of its set, and [[LRU]] replacement picks the line used longest ago.
Misses come in three kinds: [[compulsory miss]]es (first use), [[capacity miss]]es (the cache is
too small) and [[conflict miss]]es (blocks fight for one line) ({{L19-trace}}). More ways remove
conflict misses for the same size.

## Levels and averages

A modern core has an [[L1 cache]] (tens of KB, a few cycles), an [[L2 cache]] (about 1 MB, about a
dozen cycles) and a shared [[L3 cache]], the [[last-level cache (LLC)]]. The numbers differ from
chip to chip. The [[AMAT]] adds them up: hit time + miss rate × miss penalty, where the penalty of
one level is the AMAT of the next. A [[write-back cache]] writes RAM only when a
changed line leaves; a [[write-through]] cache writes it on every store.

## Virtual memory

Each program uses its own [[virtual address]]es. The [[MMU]] translates them into
[[physical address]]es with a [[page table]], one [[page]] at a time; the [[TLB]] caches recent
translations. An access to a page that is not in RAM is a [[page fault]], and the operating system
loads it from the disk ({{L19-vm}}). In {{L19-boss}} you put the levels together and compute the
AMAT of a whole hierarchy.

## Memory that takes time

The RAM of your CPU answers at once. Real memory has a [[read latency]]: a [[synchronous RAM]] gives
its data one cycle after the address, an L1 cache after about four, DRAM after hundreds
({{L19-clocked}}). A cache miss is a very long load-use stall, and everything in this chapter
exists to hide it.

## Many cores

When each core has its own cache, two copies of one line can disagree. [[Cache coherence]]
protocols keep them in step. [[MESI]] gives each line a state (Modified, Exclusive, Shared,
Invalid): when one core writes, the other copies become Invalid.

Coherence is about one address. A [[memory consistency model]] says in which order other cores see
the accesses of a core to different addresses. Under [[sequential consistency]] all cores see one
order of all accesses. Real cores put each store in a [[store buffer]] first, so x86 uses the
weaker [[TSO]]: a load can pass an older store of its own core. A [[memory fence]] makes the core
wait for its stores ({{L19-order}}).

## When the TLB misses

On a [[TLB miss]] the MMU must find the frame in RAM: a [[page table walk]]. On x86-64 the page table
has four levels, so a walk can read memory four times. That is why the TLB matters so much, and why
cores keep the upper levels of the table in a cache of their own ({{L19-tlb}}).
