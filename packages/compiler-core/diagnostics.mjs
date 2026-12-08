// Aster @asteros/compiler-core — Compile Diagnostics, Coverage & Readback Auditor

export class CompilerReport {
  constructor() {
    this.files = [];
  }

  addFile(entry) {
    this.files.push({
      file: entry.file,
      framework: entry.framework,
      blueprints: entry.blueprints ?? 0,
      totalNodes: entry.totalNodes ?? 0,
      staticNodes: entry.staticNodes ?? 0,
      dynamicSlots: entry.dynamicSlots ?? 0,
      lists: entry.lists ?? 0,
      branches: entry.branches ?? 0,
      actions: entry.actions ?? 0,
      escapeHatches: entry.escapeHatches ?? [],
      bailouts: entry.bailouts ?? [],
      warnings: entry.warnings ?? [],
    });
  }

  scanReadbackRisks(file, source) {
    const warnings = [];
    const lines = source.split('\n');
    const re = /\b(getBoundingClientRect|offsetWidth|offsetHeight|clientWidth|clientHeight|scrollHeight|getComputedStyle)\b/g;
    for (let i = 0; i < lines.length; i++) {
      let m;
      while ((m = re.exec(lines[i])) !== null) {
        warnings.push({
          file,
          line: i + 1,
          code: 'ASTER_READBACK_RISK',
          message: `Synchronous layout read '${m[1]}' may trigger ~240ms forced reflow on RK3506; prefer aster.slot.readRectCached() when inside interactive loops.`,
        });
      }
    }
    return warnings;
  }

  summary() {
    let blueprints = 0, totalNodes = 0, staticNodes = 0, dynamicSlots = 0, lists = 0, branches = 0, actions = 0;
    let escapeHatches = 0, bailouts = 0, warnings = 0;
    for (const f of this.files) {
      blueprints += f.blueprints;
      totalNodes += f.totalNodes;
      staticNodes += f.staticNodes;
      dynamicSlots += f.dynamicSlots;
      lists += f.lists;
      branches += f.branches;
      actions += f.actions;
      escapeHatches += f.escapeHatches.length;
      bailouts += f.bailouts.length;
      warnings += f.warnings.length;
    }
    const coveragePct = totalNodes + bailouts > 0
      ? Math.round((totalNodes / (totalNodes + bailouts)) * 1000) / 10
      : 100;
    return {
      files: this.files.length,
      blueprints,
      totalNodes,
      staticNodes,
      dynamicSlots,
      lists,
      branches,
      actions,
      escapeHatches,
      bailouts,
      warnings,
      coveragePct,
    };
  }

  formatText() {
    const s = this.summary();
    const lines = [
      `Aster SLOT Compiler Report — ${s.files} file(s), coverage ${s.coveragePct}%`,
      `  Blueprints: ${s.blueprints} | Nodes: ${s.totalNodes} (${s.staticNodes} pure-static, ${s.dynamicSlots} dynamic slots)`,
      `  Lists(LIS): ${s.lists} | Branches: ${s.branches} | Actions: ${s.actions} | EscapeHatches: ${s.escapeHatches} | Bailouts: ${s.bailouts}`,
    ];
    for (const f of this.files) {
      lines.push(`  • [${f.framework}] ${f.file}: ${f.blueprints} bp, ${f.totalNodes} nodes, ${f.dynamicSlots} slots, ${f.lists} lists, ${f.branches} branches, ${f.escapeHatches.length} escape, ${f.bailouts.length} bailout`);
      for (const eh of f.escapeHatches) lines.push(`      [escape] L${eh.line ?? '?'}: ${eh.reason}`);
      for (const b of f.bailouts) lines.push(`      [bailout] L${b.line ?? '?'}: ${b.reason}`);
      for (const w of f.warnings) lines.push(`      [warn] L${w.line ?? '?'}: ${w.message}`);
    }
    return lines.join('\n');
  }
}
