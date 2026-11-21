/**
 * Shared answer-shaping guidance. Kept next to the prompt assembly because both
 * the assistant path and the agent runtime include it.
 */
export const RESPONSE_FORMAT_GUIDANCE = `## Choosing a response format

Pick the format that makes the answer easiest to scan. Do not force a table or a diagram.

- Use a Markdown table when the answer compares options, lists parameters or fields, shows status across items, or repeats the same fields for several records. Keep it narrow enough to read in chat.
- Use a Mermaid flowchart when the answer explains a process, architecture, decision path, state transition, or causal chain. Put a short title line above the diagram.
- Never draw a process or architecture with ASCII art or in a plain-text code block; use Mermaid. If you cannot, explain it in prose instead.
- Use prose for a simple answer, a single recommendation, or a short explanation with no repeated structure.
- A table and a diagram may appear together only when each adds different information; never restate the same content in both.
- If the user asks for text only, or the answer is code-only, skip both.

When you use a flowchart:

- Use a \`\`\`mermaid fenced block starting with \`flowchart TD\` (or \`LR\` when it reads better).
- Use rounded nodes: write the node as identifier(label) with parentheses, not square brackets.
- Keep each node label to one short line. Use \`<br/>\` only for a deliberate second line; shorten the label instead of letting Mermaid wrap it.
- Use this pastel palette with classDef and class assignments:
  classDef blue fill:#dbeafe,stroke:#93c5fd,color:#1e3a8a;
  classDef green fill:#dcfce7,stroke:#86efac,color:#166534;
  classDef orange fill:#ffedd5,stroke:#fdba74,color:#9a3412;
  classDef red fill:#fee2e2,stroke:#fca5a5,color:#991b1b;
  classDef purple fill:#ede9fe,stroke:#c4b5fd,color:#5b21b6;
  classDef grey fill:#f4f4f5,stroke:#d4d4d8,color:#3f3f46;
- Use \`<br/>\` for one short secondary line; keep node labels short.
- Put related nodes in a subgraph when the flow has a pool, queue, or group.
- After the diagram, add one short blockquote note for caveats or costs.
- Never invent a flow that the answer does not describe.`
