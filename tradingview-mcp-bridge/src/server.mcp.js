/**
 * MCP server definition — registers all tools and connects via stdio transport.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { listAlerts, getAlert, saveIndicatorSpec, readAllIndicatorSpecs } from './store.js';

// ── Tool definitions (JSON Schema inputs) ────────────────────────────────────

const TOOLS = [
  {
    name: 'tv_list_alerts',
    description: 'List the most recent TradingView alerts received by the bridge.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'Maximum number of alerts to return (default 20, max 100).',
          default: 20,
        },
        symbol: {
          type: 'string',
          description: 'Optional ticker filter, e.g. "AAPL" or "ES1!".',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'tv_get_alert',
    description: 'Retrieve a single alert by its UUID.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', description: 'Alert UUID returned by tv_list_alerts.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'tv_analyze_alert',
    description:
      'Return a structured analysis shell for an alert. Claude fills in the analysis; this tool shapes the input/output contract.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', description: 'Alert UUID to analyse.' },
        context: {
          type: 'string',
          description: 'Optional freeform context (e.g. "4h trend is bearish, near daily resistance").',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'tv_save_indicator_spec',
    description: 'Save a Pine Script indicator or strategy specification to disk.',
    inputSchema: {
      type: 'object',
      required: ['name', 'symbol', 'interval', 'params'],
      properties: {
        name: { type: 'string', description: 'Human-readable strategy/indicator name.' },
        symbol: { type: 'string', description: 'Primary ticker this spec targets, e.g. "ES1!".' },
        interval: { type: 'string', description: 'Timeframe, e.g. "5", "15", "60", "D".' },
        params: {
          type: 'object',
          description: 'Key-value pairs for indicator parameters.',
          additionalProperties: true,
        },
        notes: { type: 'string', description: 'Optional free-text design notes.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'tv_list_indicator_specs',
    description: 'List all saved indicator/strategy specifications.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'tv_generate_pine_template',
    description:
      'Generate a Pine Script v5 indicator template from a saved spec or inline parameters.',
    inputSchema: {
      type: 'object',
      properties: {
        spec_name: {
          type: 'string',
          description: 'Name of a previously saved spec to load (optional).',
        },
        name: { type: 'string', description: 'Override indicator title.' },
        symbol: { type: 'string', description: 'Ticker context (comment only).' },
        interval: { type: 'string', description: 'Timeframe context (comment only).' },
        params: {
          type: 'object',
          description: 'Inline params to embed as Pine input() declarations.',
          additionalProperties: true,
        },
        notes: { type: 'string', description: 'Notes to embed as comments.' },
      },
      additionalProperties: false,
    },
  },
];

// ── Tool handlers ─────────────────────────────────────────────────────────────

function handleTool(name, args) {
  switch (name) {
    case 'tv_list_alerts': {
      const alerts = listAlerts({ limit: args.limit, symbol: args.symbol });
      return {
        total: alerts.length,
        alerts,
      };
    }

    case 'tv_get_alert': {
      const alert = getAlert(args.id);
      if (!alert) throw new Error(`Alert not found: ${args.id}`);
      return alert;
    }

    case 'tv_analyze_alert': {
      const alert = getAlert(args.id);
      if (!alert) throw new Error(`Alert not found: ${args.id}`);
      return {
        alert,
        context: args.context ?? null,
        analysis: {
          summary: null,          // Claude fills this in
          bias: null,             // "bullish" | "bearish" | "neutral"
          key_levels: [],         // e.g. [{ label: "resistance", price: 5250 }]
          risk_notes: [],         // strings
          indicator_ideas: [],    // strings (e.g. "Add RSI divergence check on 4h")
          suggested_entry: null,
          suggested_stop: null,
          suggested_target: null,
        },
        _note: 'Fields above are null/empty placeholders. Populate them based on the alert data and context.',
      };
    }

    case 'tv_save_indicator_spec': {
      const result = saveIndicatorSpec({
        name: args.name,
        symbol: args.symbol,
        interval: args.interval,
        params: args.params,
        notes: args.notes,
      });
      return { saved: true, ...result };
    }

    case 'tv_list_indicator_specs': {
      const specs = readAllIndicatorSpecs();
      return { total: specs.length, specs };
    }

    case 'tv_generate_pine_template': {
      // Load from disk if spec_name provided
      let base = {};
      if (args.spec_name) {
        const all = readAllIndicatorSpecs();
        const found = all.find(
          (s) => s.name?.toLowerCase() === args.spec_name.toLowerCase()
        );
        if (!found) throw new Error(`Spec not found: ${args.spec_name}`);
        base = found;
      }

      const title = args.name ?? base.name ?? 'MyIndicator';
      const symbol = args.symbol ?? base.symbol ?? 'N/A';
      const interval = args.interval ?? base.interval ?? 'N/A';
      const params = args.params ?? base.params ?? {};
      const notes = args.notes ?? base.notes ?? '';

      const inputLines = Object.entries(params)
        .map(([k, v]) => {
          const type = typeof v === 'boolean' ? 'bool' : typeof v === 'number' ? 'float' : 'string';
          const def = typeof v === 'string' ? `"${v}"` : v;
          return `${k} = input.${type}(${def}, title="${k}")`;
        })
        .join('\n');

      const pine = `// @version=5
// Indicator: ${title}
// Symbol: ${symbol} | Interval: ${interval}
${notes ? `// Notes: ${notes}` : ''}
// Generated by tradingview-bridge MCP

indicator("${title}", overlay=true)

// ── Inputs ──────────────────────────────────────────────────────────────────
${inputLines || '// (no parameters defined)'}

// ── Logic ───────────────────────────────────────────────────────────────────
// TODO: implement your logic here

// ── Plots ───────────────────────────────────────────────────────────────────
// plot(series, title="Series", color=color.blue)
`;

      return { pine_script: pine, title, symbol, interval };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

// ── Server bootstrap ──────────────────────────────────────────────────────────

export async function startMcpServer() {
  const server = new Server(
    { name: 'tradingview-bridge', version: '1.0.0' },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args = {} } = request.params;
    console.error(`[mcp] tool call: ${name}`, JSON.stringify(args));
    try {
      const result = handleTool(name, args);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    } catch (err) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: err.message }) }],
        isError: true,
      };
    }
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[mcp] tradingview-bridge MCP server running (stdio)');
}
