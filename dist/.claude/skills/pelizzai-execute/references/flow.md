# Execution flow at a glance

Derivative of `pelizzai-execute` SKILL.md and `task-cycle.md`; the text there prevails.

```mermaid
flowchart TD
    PL[Plan approved on the planning branch] --> GATE[Sequential post-plan gate:\none decision per turn,\nrecommendation + ratification]
    GATE --> DOM[Load domain + overlays]
    DOM --> PRE[Pre-flight: sweep plan for contradictions]
    PRE --> CY[Adaptive cycle per task\nref: task-cycle.md]
    CY --> T[Implement with per-artifact strategy\n+ domain + overlays]
    T --> RV[Task review\none dispatch, two verdicts]
    RV --> Q{Approved by both?}
    Q -- No --> FX[Fix and re-review\ncircuit breaker: 5 rounds/task]
    FX --> RV
    Q -- Yes --> CM[Coordinator advances the local cursor AND consolidates\na single task commit, cursor not included]
    CM --> MORE{More tasks?}
    MORE -- Yes --> CY
    MORE -- No --> OV[Overlays that may write\nsecurity + frontend + docs]
    OV --> CONS[Freeze history\nsquash-final if chosen]
    CONS --> VAL[Final review + suite + checklist]
    VAL -- Fix --> OV
    VAL -- Approved --> VC[pelizzai-verify]
    VC -- Fix --> OV
    VC -- Approved --> SEAL[validated-head = HEAD]
    SEAL --> FIN[pelizzai-finish\nseals phase delivered + destination]
    FIN --> done([Delivered in delivered\ndone observed at the next opening])
```

OODA is useful as **macro control** when there is feedback and mutable state: observe evidence,
orient against the DoD, decide, and act. It is not the mandatory reasoning of every task. The
briefing selects the technique that attacks the problem (decomposition, RCA, hypothesis,
comparison, verification); OODA only coordinates iterations when a real loop exists.
