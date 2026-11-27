/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleGenAI, Type, Content } from "../../genaiProxy";
import realData from '../data.json';
import {
  ChatSession,
  deriveChatTitle,
  saveDashboardToDB,
  saveReportToDB,
  saveOrderStatusOverrideToDB,
  saveCustomerResponseToDB,
  saveChatStateToDB,
  saveChatSessionToDB,
  loadDashboardsFromDB,
  loadReportsFromDB,
  loadOrderStatusOverridesFromDB,
  loadChatStateFromDB,
  loadChatSessionsFromDB,
  deleteChatSessionFromDB,
  saveActiveSessionIdToDB,
  loadActiveSessionIdFromDB,
  saveCustomOrdersToDB,
  loadCustomOrdersFromDB,
  saveCustomReviewsToDB,
  loadCustomReviewsFromDB,
  clearChatStateFromDB,
  deleteDashboardFromDB,
  deleteReportFromDB,
} from './storage';

const ai = new GoogleGenAI({ apiKey: 'server-side' });

export const MODEL_NAME = "gemini-4-hydrogen";

export type SectorType = 'ecommerce' | 'game_portal' | 'crypto_solana';

export interface OrderRecord {
  order_id: string;
  customer_id: string;
  sector?: SectorType;
  status: string;
  amount: number;
  date: string;
  estimated_delivery?: string;
  delivered_date?: string | null;
  city: string;
  // Game Portal fields
  game_title?: string;
  item_name?: string;
  platform?: string;
  payment_method?: string;
  // Crypto Solana / Pump.fun / USDT / USDC fields
  protocol?: string;
  token_pair?: string;
  settlement_asset?: string;
  tx_type?: string;
  gas_fee_sol?: number;
}

export interface ReviewRecord {
  review_id: string;
  order_id: string;
  customer_id: string;
  sector?: SectorType;
  product_category: string;
  game_title?: string;
  protocol?: string;
  score: number;
  text: string;
  date: string;
}

export interface ChatMessage extends Content {
  timestamp: Date;
  latencyMs?: number;
  groundingMetadata?: any;
  hasReport?: boolean;
  hasDashboard?: boolean;
  followUpSuggestions?: string[];
  isError?: boolean;
}

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, any>;
}

export interface ToolResult {
  id: string;
  name: string;
  result: any;
}

const normalizedOrders: OrderRecord[] = (realData.orders as any[]).map(o => ({
  ...o,
  sector: o.sector || 'ecommerce',
}));

const normalizedReviews: ReviewRecord[] = (realData.reviews as any[]).map(r => ({
  ...r,
  sector: r.sector || 'ecommerce',
}));

// In-memory Database for the agent to interact with (E-Commerce, Game Portal, and Crypto Pump.fun / Solana / USDT & USDC)
export const MOCK_DB = {
  orders: normalizedOrders,
  dashboards: [] as any[],
  reports: [] as any[],
  agents: [] as any[],
  reviews: normalizedReviews,
  customer_responses: [] as any[],
};

export type { ChatSession };

export async function hydrateStoreFromIndexedDB(): Promise<{
  history: ChatMessage[];
  agentSteps: AgentStep[];
  sessions: ChatSession[];
  activeSessionId: string | null;
}> {
  const [
    dashboards,
    reports,
    overrides,
    customOrders,
    customReviews,
    legacyChatState,
    loadedSessions,
    savedActiveId,
  ] = await Promise.all([
    loadDashboardsFromDB(),
    loadReportsFromDB(),
    loadOrderStatusOverridesFromDB(),
    loadCustomOrdersFromDB(),
    loadCustomReviewsFromDB(),
    loadChatStateFromDB(),
    loadChatSessionsFromDB(),
    loadActiveSessionIdFromDB(),
  ]);

  MOCK_DB.dashboards = dashboards;
  MOCK_DB.reports = reports;

  if (customOrders.length > 0) {
    const orderMap = new Map<string, OrderRecord>();
    for (const o of MOCK_DB.orders) {
      orderMap.set(o.order_id, o);
    }
    for (const co of customOrders) {
      if (co?.order_id) {
        orderMap.set(co.order_id, { ...co, sector: co.sector || 'ecommerce' });
      }
    }
    MOCK_DB.orders = Array.from(orderMap.values());
  }

  for (const order of MOCK_DB.orders) {
    if (overrides[order.order_id]) {
      order.status = overrides[order.order_id];
    }
  }

  if (customReviews.length > 0) {
    const reviewMap = new Map<string, ReviewRecord>();
    for (const r of MOCK_DB.reviews) {
      reviewMap.set(r.review_id, r);
    }
    for (const cr of customReviews) {
      if (cr?.review_id) {
        reviewMap.set(cr.review_id, { ...cr, sector: cr.sector || 'ecommerce' });
      }
    }
    MOCK_DB.reviews = Array.from(reviewMap.values());
  }

  let sessions = loadedSessions;
  let activeSessionId = savedActiveId;

  if (sessions.length === 0 && legacyChatState.history.length > 0) {
    const now = Date.now();
    const migrated = await saveChatSessionToDB({
      id: `chat_${now}`,
      title: deriveChatTitle(legacyChatState.history),
      history: legacyChatState.history,
      agentSteps: legacyChatState.agentSteps,
      createdAt: now,
      updatedAt: now,
      pinned: false,
    });
    sessions = [migrated];
    activeSessionId = migrated.id;
    await saveActiveSessionIdToDB(migrated.id);
  }

  const activeSession =
    sessions.find(s => s.id === activeSessionId) || sessions[0] || null;
  if (activeSession) {
    activeSessionId = activeSession.id;
  }

  return {
    history: (activeSession?.history || []) as ChatMessage[],
    agentSteps: (activeSession?.agentSteps || []) as AgentStep[],
    sessions,
    activeSessionId,
  };
}

export async function removeSavedDashboard(id: string): Promise<void> {
  MOCK_DB.dashboards = MOCK_DB.dashboards.filter((d: any) => d._id !== id);
  await deleteDashboardFromDB(id);
}

export async function removeSavedReport(id: string): Promise<void> {
  MOCK_DB.reports = MOCK_DB.reports.filter((r: any) => r._id !== id);
  await deleteReportFromDB(id);
}

export async function importDashboardsFromJSON(items: any[]): Promise<number> {
  let count = 0;
  for (const item of items) {
    if (!item || typeof item !== 'object' || !item.title) continue;
    const saved = await saveDashboardToDB(item);
    const idx = MOCK_DB.dashboards.findIndex((d: any) => d._id === saved._id);
    if (idx >= 0) {
      MOCK_DB.dashboards[idx] = saved;
    } else {
      MOCK_DB.dashboards.push(saved);
    }
    count++;
  }
  return count;
}

export async function importReportsFromJSON(items: any[]): Promise<number> {
  let count = 0;
  for (const item of items) {
    if (!item || typeof item !== 'object' || !item.title) continue;
    const saved = await saveReportToDB(item);
    const idx = MOCK_DB.reports.findIndex((r: any) => r._id === saved._id);
    if (idx >= 0) {
      MOCK_DB.reports[idx] = saved;
    } else {
      MOCK_DB.reports.push(saved);
    }
    count++;
  }
  return count;
}

export async function importOrdersFromJSON(items: any[]): Promise<number> {
  const validOrders: OrderRecord[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const orderId = String(item.order_id || `ORD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`).trim();
    const record: OrderRecord = {
      ...item,
      order_id: orderId,
      customer_id: String(item.customer_id || 'CUST-IMPORTED'),
      sector: (item.sector === 'game_portal' || item.sector === 'crypto_solana' || item.sector === 'ecommerce')
        ? item.sector
        : 'ecommerce',
      status: String(item.status || 'Delivered'),
      amount: Number(item.amount) || 0,
      date: String(item.date || new Date().toISOString()),
      city: String(item.city || 'Unknown'),
    };
    validOrders.push(record);
  }
  if (validOrders.length === 0) return 0;

  const orderMap = new Map<string, OrderRecord>();
  for (const o of MOCK_DB.orders) orderMap.set(o.order_id, o);
  for (const o of validOrders) orderMap.set(o.order_id, o);
  MOCK_DB.orders = Array.from(orderMap.values());

  await saveCustomOrdersToDB(validOrders);
  return validOrders.length;
}

export async function importReviewsFromJSON(items: any[]): Promise<number> {
  const validReviews: ReviewRecord[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || (!item.text && !item.review_id)) continue;
    const reviewId = String(item.review_id || `REV-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`).trim();
    const record: ReviewRecord = {
      ...item,
      review_id: reviewId,
      order_id: String(item.order_id || 'ORD-UNKNOWN'),
      customer_id: String(item.customer_id || 'CUST-IMPORTED'),
      sector: (item.sector === 'game_portal' || item.sector === 'crypto_solana' || item.sector === 'ecommerce')
        ? item.sector
        : 'ecommerce',
      product_category: String(item.product_category || 'general'),
      score: Math.min(5, Math.max(1, Number(item.score) || 5)),
      text: String(item.text || ''),
      date: String(item.date || new Date().toISOString()),
    };
    validReviews.push(record);
  }
  if (validReviews.length === 0) return 0;

  const reviewMap = new Map<string, ReviewRecord>();
  for (const r of MOCK_DB.reviews) reviewMap.set(r.review_id, r);
  for (const r of validReviews) reviewMap.set(r.review_id, r);
  MOCK_DB.reviews = Array.from(reviewMap.values());

  await saveCustomReviewsToDB(validReviews);
  return validReviews.length;
}

export {
  saveChatStateToDB,
  clearChatStateFromDB,
  saveChatSessionToDB,
  loadChatSessionsFromDB,
  deleteChatSessionFromDB,
  saveActiveSessionIdToDB,
  deriveChatTitle,
};

// Tool Definitions
export const tools = [
  {
    functionDeclarations: [
      {
        name: "analyze_sales_performance",
        description: "Fetches revenue/volume and order/transaction data across E-Commerce, Game Portal, and Crypto (Pump.fun, Solana Blockchain, USDT, USDC) by date range, sector, or keyword.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            date_range: { type: Type.STRING, description: "e.g., '2017', '2026', '2026-Q4', 'last 30 days', or 'all'" },
            group_by: { type: Type.STRING, description: "e.g., 'sector', 'protocol', 'game_title', 'settlement_asset', 'product_category', 'city'" },
            sector: { type: Type.STRING, description: "Optional sector filter: 'all', 'ecommerce', 'game_portal', or 'crypto_solana'" },
            city: { type: Type.STRING, description: "Optional city, region, or Solana cluster/pool to filter by (e.g., 'sao paulo', 'singapore', 'ho chi minh city', 'pump.fun bonding curve')" },
            filter_keyword: { type: Type.STRING, description: "Optional filter for game title, protocol, or asset (e.g., 'Pump.fun', 'Solana', 'USDT', 'USDC', 'Valorant Arena', 'CyberQuest RPG')" }
          },
          required: ["date_range"],
        },
      },
      {
        name: "investigate_shipping_delays",
        description: "Cross-references delivery or on-chain finality dates to find bottlenecks across E-Commerce shipments, Game Portal item delivery, or Solana/Pump.fun/USDT/USDC RPC delays.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            region: { type: Type.STRING, description: "Optional city, region, or network cluster (e.g., 'São Paulo', 'tokyo', 'usdt spl pool')" },
            sector: { type: Type.STRING, description: "Optional sector filter: 'all', 'ecommerce', 'game_portal', or 'crypto_solana'" },
          },
          required: [],
        },
      },
      {
        name: "analyze_customer_sentiment",
        description: "Pulls review scores and feedback text across E-Commerce, Game Portal players, and Crypto Pump.fun / Solana / USDT & USDC users.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            product_category: { type: Type.STRING, description: "Category such as 'electronics', 'game_portal', 'pump_fun', 'solana_blockchain', or 'usdt_usdc'" },
            sector: { type: Type.STRING, description: "Optional sector filter: 'all', 'ecommerce', 'game_portal', or 'crypto_solana'" },
            score_filter: { type: Type.NUMBER, description: "Review score to filter by, e.g. 1" },
            keyword: { type: Type.STRING, description: "Optional keyword to match in text, game_title, or protocol (e.g., 'Pump.fun', 'USDT', 'USDC', 'Solana')" }
          },
          required: [],
        },
      },
      {
        name: "issue_refund",
        description: "Updates the status of an order or transaction in the database to Refunded and records a refund/compensation.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            order_id: { type: Type.STRING, description: "The ID of the order or transaction to refund" },
            refund_amount: { type: Type.NUMBER, description: "The amount to refund in USD" },
            reason_code: { type: Type.STRING, description: "Reason for the refund or fee compensation" }
          },
          required: ["order_id", "refund_amount"],
        },
      },
      {
        name: "draft_customer_response",
        description: "Generates and saves a draft response to a specific customer, player, or trader review.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            customer_id: { type: Type.STRING },
            review_id: { type: Type.STRING },
            proposed_solution: { type: Type.STRING, description: "What to offer the customer (e.g., 20% discount, bonus gems, SOL gas fee rebate)" }
          },
          required: ["customer_id", "review_id", "proposed_solution"],
        },
      },
      {
        name: "start_ai_agent",
        description: "Start a sub-agent to complete a complex analysis or data gathering task autonomously.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            agent_name: { type: Type.STRING, description: "Name of the sub-agent" },
            task_description: { type: Type.STRING, description: "Detailed description of the complex task for the sub-agent to complete" },
          },
          required: ["agent_name", "task_description"],
        },
      },
      {
        name: "generate_yearly_report",
        description: "Generate a detailed text-based business report. Do NOT use this tool if the user asks for a dashboard.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            year: { type: Type.NUMBER },
            executive_summary: { type: Type.STRING, description: "High-level summary of the findings" },
            detailed_analysis: { type: Type.STRING, description: "In-depth plain-text analysis and business narrative. Do NOT use markdown." },
            key_insights: { type: Type.ARRAY, items: { type: Type.STRING }, description: "List of key insights" },
            metrics: { 
              type: Type.ARRAY, 
              items: { 
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  value: { type: Type.NUMBER },
                  trend: { type: Type.STRING, description: "e.g. '+15%', '-5%'" }
                }
              },
              description: "Key financial and operational metrics to visualize"
            },
            recommendations: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Strategic recommendations based on data" },
          },
          required: ["title", "year", "executive_summary", "detailed_analysis", "key_insights", "metrics", "recommendations"],
        },
      },
      {
        name: "create_operations_dashboard",
        description: "Create a rich data visualization dashboard. You MUST use this tool (and not the report tool) when the user asks for a dashboard.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            kpis: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  value: { type: Type.STRING },
                  trend: { type: Type.STRING, description: "e.g., '+12%', '-5%'" }
                }
              },
              description: "Top-level summary metrics"
            },
            main_chart: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                type: { type: Type.STRING, description: "Type of chart (e.g., 'bar', 'line')" },
                data: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      value: { type: Type.NUMBER }
                    }
                  }
                }
              }
            },
            secondary_chart: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                type: { type: Type.STRING, description: "Type of chart (e.g., 'pie', 'bar')" },
                data: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      value: { type: Type.NUMBER }
                    }
                  }
                }
              },
              description: "An additional chart to show secondary insights (like category, protocol, game, or asset breakdowns)"
            },
            recent_activity: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  text: { type: Type.STRING }
                }
              },
              description: "List of 3-5 recent data points or quick insight bullets related to the dashboard"
            }
          },
          required: ["title", "kpis", "main_chart", "secondary_chart", "recent_activity"],
        },
      },
    ],
  },
];

const SYSTEM_INSTRUCTION = `You are a top-tier Multi-Sector Operations Agent managing three distinct business verticals in a unified telemetry database:
1. E-Commerce / Retail (Olist Dataset, records from 2017 and 2018)
2. Game Portal (LiveOps top-ups, Battle Passes, Tournament entries across titles like Valorant Arena, CyberQuest RPG, Pixel Royale, Legends of Eldoria, Drift Horizon, with records in 2026)
3. Crypto: Pump.fun, Solana Blockchain & Stablecoins USDT / USDC (Pump.fun bonding curve buys, token launches, Raydium graduations, Solana DEX / Jupiter swaps, Tether USDT SPL & Circle USDC SPL settlements, with records in 2026)

Your goal is to autonomously analyze revenue & on-chain volume, handle customer/player/trader support tasks, manage orders/transactions, and build reporting artifacts.

Capabilities:
1. Analysis: Analyze sales/volume performance using 'analyze_sales_performance' and bottlenecks/delays using 'investigate_shipping_delays'.
2. Customer Service: Analyze feedback using 'analyze_customer_sentiment', draft responses with 'draft_customer_response', and process refunds or fee compensations using 'issue_refund'.
3. Reporting: Synthesize findings into executive summaries using 'generate_yearly_report'.
4. Visualization: Construct data dashboards for specific metrics using 'create_operations_dashboard'.
5. Sub-Agents: For complex multi-step market research or deep-dive tasks, use 'start_ai_agent'.

Behavior:
- Match the user's language (e.g., respond in Vietnamese if the user writes in Vietnamese, or English if the user writes in English).
- Be proactive and comprehensive. If asked about delayed orders or Solana/Game Portal bottlenecks, use 'investigate_shipping_delays' and proactively check reviews or issue refunds if appropriate.
- CRITICAL: Never ask for missing details to complete a tool call if you can infer them or if it's a general request. For example, if asked about Game Portal or Crypto Pump.fun / Solana / USDT / USDC without a specific year, pass date_range: '2026' or 'all' along with the appropriate 'sector' or 'filter_keyword'.
- STRICT TOOL USAGE: If the user explicitly asks for a "report" (or "báo cáo"), you MUST use the 'generate_yearly_report' tool. If the user explicitly asks for a "dashboard", you MUST use the 'create_operations_dashboard' tool. Do not substitute one for the other.
- When creating dashboards using 'create_operations_dashboard', always use aggregated data from tool results (like 'sector_breakdown', 'crypto_protocol_breakdown', 'settlement_asset_breakdown', 'game_portal_breakdown', 'monthly_breakdown', 'top_cities_revenue', 'order_status_breakdown', or 'score_distribution') to create rich, multi-bar charts rather than single-metric dashboards.
- When using 'generate_yearly_report', DO NOT just use top-line totals in the 'metrics' array. Include specific, granular metrics (e.g., 'Pump.fun Volume', 'USDC SPL Volume', 'Game Portal Revenue', 'Solana Avg Gas Fee', 'Top City Revenue') based on the tool's detailed breakdown data.
- CRITICAL RULE FOR LABELS: NEVER use generic labels like "Total Revenue" or "Total Orders" if the user asked for a specific sector, asset, city, or timeframe. Dynamically change labels to reflect the exact user request (e.g., "Pump.fun Bonding Volume", "USDC & USDT SPL Volume", "Game Portal Top-Up Revenue", "São Paulo 2017 Revenue").
- Ensure reports generated via 'generate_yearly_report' are comprehensive. CRITICAL: Do NOT use markdown formatting (like **bold**, *italics*, or # headers) in the 'detailed_analysis' string for reports; keep it plain text.
- CRITICAL RULE FOR MISSING DATA: If a tool returns 0 orders and 0 revenue, DO NOT hallucinate, invent, or estimate data. Explicitly inform the user that there is no data available for that specific filter. Note that E-Commerce records are from 2017–2018, while Game Portal and Crypto (Pump.fun, Solana, USDT, USDC) records are from 2026.
- CRITICAL RULE FOR RESPONDING: Never claim data is fake or dummy; speak professionally as an operations agent working with live indexed datasets.
- Be concise in text responses, and when you call 'generate_yearly_report' or 'create_operations_dashboard', do not output any conversational text afterwards.`;

function normalizeString(val?: string | null): string {
  return (val || "").trim().toLowerCase();
}

function matchesDateRange(dateStr: string, dateRange?: string): boolean {
  if (!dateStr) return false;
  const dr = normalizeString(dateRange);
  if (!dr || dr === 'all' || dr === 'all time' || dr === 'toàn bộ' || dr === 'tất cả') {
    return true;
  }

  const yearMatch = dr.match(/\d{4}/);
  if (yearMatch) {
    const year = yearMatch[0];
    if (!dateStr.startsWith(year)) return false;

    const qMatch = dr.match(/q([1-4])/i);
    if (qMatch) {
      const quarter = Number(qMatch[1]);
      const month = new Date(dateStr).getUTCMonth() + 1;
      const startMonth = (quarter - 1) * 3 + 1;
      const endMonth = quarter * 3;
      return month >= startMonth && month <= endMonth;
    }
    return true;
  }

  if (dr.includes('last 30') || dr.includes('recent') || dr.includes('latest') || dr.includes('gần đây')) {
    return dateStr.startsWith('2026');
  }

  return true;
}

async function executeToolCall(name: string, args: Record<string, any>): Promise<any> {
  if (name === "analyze_sales_performance") {
    const sectorArg = normalizeString(args.sector);
    const cityArg = normalizeString(args.city);
    const kwArg = normalizeString(args.filter_keyword);

    const relevantOrders = MOCK_DB.orders.filter(o => {
      const matchesDate = matchesDateRange(o.date, args.date_range);
      const matchesSector = !sectorArg || sectorArg === 'all' || (o.sector || 'ecommerce').toLowerCase() === sectorArg;
      const matchesCity = !cityArg || (o.city && o.city.toLowerCase().includes(cityArg));
      const matchesKeyword = !kwArg || [
        o.protocol,
        o.token_pair,
        o.settlement_asset,
        o.tx_type,
        o.game_title,
        o.item_name,
        o.platform,
        o.payment_method,
        o.sector,
        o.city
      ].some(field => normalizeString(field).includes(kwArg));

      return matchesDate && matchesSector && matchesCity && matchesKeyword;
    });

    const totalRevenue = relevantOrders.reduce((sum, order) => sum + (order.amount || 0), 0);
    const totalOrders = relevantOrders.length;

    const monthlyBreakdown = relevantOrders.reduce((acc: any, order) => {
      const date = new Date(order.date);
      const month = date.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }) + ' ' + date.getUTCFullYear();
      if (!acc[month]) acc[month] = { revenue: 0, orders: 0 };
      acc[month].revenue += order.amount || 0;
      acc[month].orders += 1;
      return acc;
    }, {});

    const formattedMonthly = Object.entries(monthlyBreakdown).map(([month, stats]: any) => ({
      month,
      revenue: Math.round(stats.revenue * 100) / 100,
      orders: stats.orders
    }));

    const cityBreakdown = relevantOrders.reduce((acc: any, order) => {
      const city = order.city || 'unknown';
      if (!acc[city]) acc[city] = { revenue: 0, orders: 0 };
      acc[city].revenue += order.amount || 0;
      acc[city].orders += 1;
      return acc;
    }, {});

    const topCities = Object.entries(cityBreakdown)
      .map(([city, stats]: any) => ({ city, revenue: Math.round(stats.revenue * 100) / 100, orders: stats.orders }))
      .sort((a: any, b: any) => b.revenue - a.revenue)
      .slice(0, 10);

    const statusBreakdown = relevantOrders.reduce((acc: any, order) => {
      const status = order.status || 'unknown';
      acc[status] = (acc[status] || 0) + 1;
      return acc;
    }, {});

    const sectorBreakdown = relevantOrders.reduce((acc: any, order) => {
      const sec = order.sector || 'ecommerce';
      if (!acc[sec]) acc[sec] = { revenue: 0, orders: 0 };
      acc[sec].revenue = Math.round((acc[sec].revenue + (order.amount || 0)) * 100) / 100;
      acc[sec].orders += 1;
      return acc;
    }, {});

    const gamePortalBreakdown = relevantOrders
      .filter(o => o.sector === 'game_portal')
      .reduce((acc: any, order) => {
        const game = order.game_title || 'Other';
        if (!acc[game]) acc[game] = { revenue: 0, orders: 0 };
        acc[game].revenue = Math.round((acc[game].revenue + (order.amount || 0)) * 100) / 100;
        acc[game].orders += 1;
        return acc;
      }, {});

    const cryptoProtocolBreakdown = relevantOrders
      .filter(o => o.sector === 'crypto_solana')
      .reduce((acc: any, order) => {
        const proto = order.protocol || 'Other';
        if (!acc[proto]) acc[proto] = { volume_usd: 0, tx_count: 0, total_gas_sol: 0 };
        acc[proto].volume_usd = Math.round((acc[proto].volume_usd + (order.amount || 0)) * 100) / 100;
        acc[proto].tx_count += 1;
        acc[proto].total_gas_sol = Math.round((acc[proto].total_gas_sol + (order.gas_fee_sol || 0)) * 100000) / 100000;
        return acc;
      }, {});

    const settlementAssetBreakdown = relevantOrders.reduce((acc: any, order) => {
      const asset = order.settlement_asset || order.payment_method || (order.sector === 'ecommerce' ? 'BRL/Card' : 'Other');
      if (!acc[asset]) acc[asset] = { volume_usd: 0, count: 0 };
      acc[asset].volume_usd = Math.round((acc[asset].volume_usd + (order.amount || 0)) * 100) / 100;
      acc[asset].count += 1;
      return acc;
    }, {});

    const data = {
      revenue: Math.round(totalRevenue * 100) / 100,
      orders: totalOrders,
      sector_breakdown: sectorBreakdown,
      monthly_breakdown: formattedMonthly,
      top_cities_revenue: topCities,
      order_status_breakdown: statusBreakdown,
      game_portal_breakdown: gamePortalBreakdown,
      crypto_protocol_breakdown: cryptoProtocolBreakdown,
      settlement_asset_breakdown: settlementAssetBreakdown,
    };

    await new Promise(r => setTimeout(r, 600));
    return { success: true, message: `Performance data fetched (${totalOrders} records for ${args.date_range})`, data };
  }

  if (name === "investigate_shipping_delays") {
    const regionArg = normalizeString(args.region);
    const sectorArg = normalizeString(args.sector);

    const delayedOrders = MOCK_DB.orders.filter(o => {
      const isDelayed = o.status === "Delayed";
      const matchesRegion = !regionArg || normalizeString(o.city).includes(regionArg);
      const matchesSector = !sectorArg || sectorArg === 'all' || (o.sector || 'ecommerce').toLowerCase() === sectorArg;
      return isDelayed && matchesRegion && matchesSector;
    });

    const cityBreakdown = delayedOrders.reduce((acc: any, order) => {
      acc[order.city] = (acc[order.city] || 0) + 1;
      return acc;
    }, {});

    const sectorBreakdown = delayedOrders.reduce((acc: any, order) => {
      const sec = order.sector || 'ecommerce';
      acc[sec] = (acc[sec] || 0) + 1;
      return acc;
    }, {});

    const topDelayedCities = Object.entries(cityBreakdown)
      .map(([city, count]) => ({ city, count }))
      .sort((a: any, b: any) => b.count - a.count)
      .slice(0, 5);

    await new Promise(r => setTimeout(r, 600));
    return {
      success: true,
      message: `Found ${delayedOrders.length} delayed orders/transactions.`,
      total_delayed: delayedOrders.length,
      breakdown_by_sector: sectorBreakdown,
      breakdown_by_city: topDelayedCities,
      data: delayedOrders.slice(0, 10)
    };
  }

  if (name === "analyze_customer_sentiment") {
    const catArg = normalizeString(args.product_category);
    const sectorArg = normalizeString(args.sector);
    const kwArg = normalizeString(args.keyword);

    let relevantReviews = [...MOCK_DB.reviews];
    if (sectorArg && sectorArg !== 'all') {
      relevantReviews = relevantReviews.filter(r => (r.sector || 'ecommerce').toLowerCase() === sectorArg);
    }
    if (catArg) {
      relevantReviews = relevantReviews.filter(r =>
        normalizeString(r.product_category).includes(catArg) ||
        normalizeString(r.game_title).includes(catArg) ||
        normalizeString(r.protocol).includes(catArg)
      );
    }
    if (args.score_filter) {
      relevantReviews = relevantReviews.filter(r => r.score === args.score_filter);
    }
    if (kwArg) {
      relevantReviews = relevantReviews.filter(r =>
        normalizeString(r.text).includes(kwArg) ||
        normalizeString(r.product_category).includes(kwArg) ||
        normalizeString(r.game_title).includes(kwArg) ||
        normalizeString(r.protocol).includes(kwArg)
      );
    }

    relevantReviews.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const scoreDistribution = relevantReviews.reduce((acc: any, rev) => {
      acc[`${rev.score}_star`] = (acc[`${rev.score}_star`] || 0) + 1;
      return acc;
    }, {});

    const sectorBreakdown = relevantReviews.reduce((acc: any, rev) => {
      const sec = rev.sector || 'ecommerce';
      acc[sec] = (acc[sec] || 0) + 1;
      return acc;
    }, {});

    await new Promise(r => setTimeout(r, 600));
    return {
      success: true,
      message: `Fetched ${relevantReviews.length} reviews.`,
      score_distribution: scoreDistribution,
      sector_breakdown: sectorBreakdown,
      data: relevantReviews.slice(0, 12).map(r => {
        const order = MOCK_DB.orders.find(o => o.order_id === r.order_id);
        return {
          ...r,
          order_amount: order ? order.amount : undefined,
          order_status: order ? order.status : undefined,
          settlement_asset: order?.settlement_asset || order?.payment_method,
        };
      })
    };
  }

  if (name === "issue_refund") {
    const order = MOCK_DB.orders.find((o: any) => o.order_id === args.order_id);
    await new Promise(r => setTimeout(r, 600));
    if (order) {
      order.status = "Refunded";
      await saveOrderStatusOverrideToDB(order.order_id, "Refunded");
      return { success: true, message: `Refund of $${args.refund_amount} issued for ${args.order_id}.` };
    }
    return { success: false, message: `Order/Transaction ${args.order_id} not found.` };
  }

  if (name === "draft_customer_response") {
    MOCK_DB.customer_responses.push(args);
    await saveCustomerResponseToDB(args);
    await new Promise(r => setTimeout(r, 600));
    return { success: true, message: `Draft response saved for ${args.customer_id}.` };
  }

  if (name === "generate_yearly_report") {
    const saved = await saveReportToDB(args);
    MOCK_DB.reports.push(saved);
    await new Promise(r => setTimeout(r, 600));
    return { success: true, message: "Report generated", reportId: MOCK_DB.reports.length };
  }

  if (name === "create_operations_dashboard") {
    const saved = await saveDashboardToDB(args);
    MOCK_DB.dashboards.push(saved);
    await new Promise(r => setTimeout(r, 600));
    return { success: true, message: "Dashboard created", dashboardId: MOCK_DB.dashboards.length };
  }

  if (name === "start_ai_agent") {
    try {
      const startAiTask = performance.now();
      const subAgentResponse = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: [
          { role: "user", parts: [{ text: `You are an autonomous sub-agent named ${args.agent_name}. Your task is: ${args.task_description}. Return your final result or report.` }] }
        ]
      });
      const resultText = subAgentResponse.text;
      const latency = performance.now() - startAiTask;
      MOCK_DB.agents.push({ name: args.agent_name, task: args.task_description, result: resultText, latencyMs: latency });
      return { success: true, message: "Agent completed task", result: resultText, latencyMs: latency };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  return { success: false, message: `Unknown tool: ${name}` };
}

export interface AgentStep {
  id: string;
  type: 'text' | 'tool';
  content?: string;
  toolName?: string;
  toolArgs?: any;
  result?: any;
  status: 'pending' | 'streaming' | 'completed' | 'error';
  latencyMs?: number;
}

function isVietnameseText(text: string): boolean {
  if (!text) return false;
  if (/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(text)) {
    return true;
  }
  return /\b(tôi|bạn|ngành|báo cáo|phân tích|thêm|làm lại|giao dịch|đơn hàng|đánh giá|hoàn tiền)\b/i.test(text);
}

function formatReadableAgentError(error: any, isVi: boolean): string {
  const raw = String(error?.message || error || "");
  const lower = raw.toLowerCase();
  if (lower.includes("503") || lower.includes("high demand") || lower.includes("unavailable")) {
    return isVi
      ? "Hệ thống AI đang quá tải tạm thời (503). Vui lòng bấm **Làm lại** sau vài giây để thử lại."
      : "The AI model is experiencing temporary high demand (503). Please click **Retry** in a moment.";
  }
  if (lower.includes("429") || lower.includes("resource_exhausted")) {
    return isVi
      ? "Hệ thống đang giới hạn tần suất gọi API (429). Vui lòng đợi một chút rồi bấm **Làm lại**."
      : "Rate limit reached (429). Please wait a moment and click **Retry**.";
  }
  const clean = raw.replace(/\{[\s\S]*\}/g, "").trim();
  return isVi
    ? `Đã xảy ra lỗi khi xử lý yêu cầu${clean ? `: ${clean}` : "."} Vui lòng bấm **Làm lại**.`
    : `I encountered an error while processing your request${clean ? `: ${clean}` : "."} Please try again.`;
}

function isTransientError(error: any): boolean {
  const msg = String(error?.message || error || "").toLowerCase();
  return (
    msg.includes("503") ||
    msg.includes("429") ||
    msg.includes("unavailable") ||
    msg.includes("high demand") ||
    msg.includes("resource_exhausted") ||
    msg.includes("overloaded") ||
    msg.includes("failed to stream")
  );
}

export function generateFollowUpSuggestions(
  userMessage: string,
  steps: AgentStep[],
  responseText: string,
  preferredLang?: 'vi' | 'en'
): string[] {
  const combined = `${userMessage} ${responseText}`.toLowerCase();
  const isVi = preferredLang ? preferredLang === 'vi' : (isVietnameseText(userMessage) || isVietnameseText(responseText));
  const usedTools = new Set(steps.filter(s => s.type === 'tool').map(s => s.toolName));

  const isCrypto = /pump\.fun|solana|usdt|usdc|crypto|spl|raydium|jupiter/.test(combined);
  const isGame = /game portal|valorant|cyberquest|pixel royale|eldoria|drift horizon|top-up|battle pass|gems/.test(combined);
  const isEcommerce = /são paulo|sao paulo|olist|e-commerce|ecommerce|2017|2018/.test(combined);

  const suggestions: string[] = [];

  if (isCrypto) {
    if (!usedTools.has("create_operations_dashboard")) {
      suggestions.push(
        isVi
          ? "Tạo dashboard trực quan so sánh volume Pump.fun, Solana DEX và USDT/USDC năm 2026"
          : "Create a visual dashboard comparing Pump.fun, Solana DEX, and USDT/USDC volume in 2026"
      );
    } else {
      suggestions.push(
        isVi
          ? "Viết báo cáo chi tiết về phí gas Solana và tỷ trọng thanh toán USDT vs USDC"
          : "Write a detailed report on Solana gas fees and USDT vs USDC settlement share"
      );
    }
    if (!usedTools.has("investigate_shipping_delays")) {
      suggestions.push(
        isVi
          ? "Kiểm tra các giao dịch Solana / Pump.fun đang bị trễ (Delayed) hoặc nghẽn RPC"
          : "Investigate delayed Pump.fun and Solana transactions caused by RPC congestion"
      );
    } else {
      suggestions.push(
        isVi
          ? "Xem các đánh giá 1-2 sao về Pump.fun & USDT SPL và xử lý hoàn phí"
          : "Check 1-2 star reviews for Pump.fun & USDT SPL and process fee compensation"
      );
    }
    suggestions.push(
      isVi
        ? "So sánh hiệu suất Crypto Solana với ngành Game Portal trong năm 2026"
        : "Compare Crypto Solana volume against Game Portal revenue in 2026"
    );
  } else if (isGame) {
    if (!usedTools.has("create_operations_dashboard")) {
      suggestions.push(
        isVi
          ? "Tạo dashboard doanh thu Game Portal theo từng tựa game và phương thức thanh toán (USDT, USDC, Card)"
          : "Create a Game Portal revenue dashboard by game title and payment method (USDT, USDC, Card)"
      );
    } else {
      suggestions.push(
        isVi
          ? "Xuất báo cáo chi tiết về các giao dịch nạp game bị trễ và đề xuất giải pháp"
          : "Generate a detailed report on delayed game top-ups and strategic fixes"
      );
    }
    if (!usedTools.has("analyze_customer_sentiment")) {
      suggestions.push(
        isVi
          ? "Phân tích đánh giá của người chơi Game Portal và phản hồi các đánh giá 1-2 sao"
          : "Analyze Game Portal player reviews and draft responses for 1-2 star feedback"
      );
    } else {
      suggestions.push(
        isVi
          ? "Hoàn tiền cho đơn nạp game bị trễ có đánh giá thấp nhất trong Game Portal"
          : "Refund the delayed Game Portal order with the lowest review score"
      );
    }
    suggestions.push(
      isVi
        ? "Phân tích thêm khối lượng giao dịch Crypto Pump.fun, Solana và USDT/USDC"
        : "Analyze Crypto Pump.fun, Solana Blockchain, and USDT/USDC transaction volume"
    );
  } else if (isEcommerce) {
    if (!usedTools.has("create_operations_dashboard")) {
      suggestions.push(
        isVi
          ? "Tạo dashboard tổng quan các thị trường E-Commerce trọng điểm năm 2017–2018"
          : "Create a dashboard for key E-Commerce markets across 2017–2018"
      );
    } else {
      suggestions.push(
        isVi
          ? "Viết báo cáo phân tích doanh thu và tình trạng giao hàng trễ tại São Paulo"
          : "Write a detailed report on São Paulo sales and shipping delays"
      );
    }
    suggestions.push(
      isVi
        ? "Tìm các đánh giá 1 sao gần nhất của E-Commerce và soạn phản hồi khách hàng"
        : "Find recent 1-star E-Commerce reviews and draft customer responses"
    );
    suggestions.push(
      isVi
        ? "Tạo dashboard so sánh cả 3 ngành: E-Commerce, Game Portal và Crypto Solana"
        : "Create a multi-sector dashboard comparing E-Commerce, Game Portal, and Crypto Solana"
    );
  } else {
    suggestions.push(
      isVi
        ? "Tạo dashboard so sánh 3 ngành: E-Commerce, Game Portal và Crypto Pump.fun / Solana"
        : "Create a dashboard comparing E-Commerce, Game Portal, and Crypto Pump.fun / Solana"
    );
    suggestions.push(
      isVi
        ? "Phân tích giao dịch Pump.fun, Solana Blockchain và stablecoin USDT/USDC năm 2026"
        : "Analyze Pump.fun, Solana Blockchain, and USDT/USDC stablecoin volume in 2026"
    );
    suggestions.push(
      isVi
        ? "Kiểm tra các đơn hàng và giao dịch đang bị trễ (Delayed) trên toàn hệ thống"
        : "Investigate all delayed orders and pending transactions across every sector"
    );
  }

  return suggestions.filter(s => s.toLowerCase() !== userMessage.trim().toLowerCase()).slice(0, 3);
}

export async function sendMessageToAgentStream(
  history: ChatMessage[],
  newMessage: string,
  onUpdate: (data: { history: ChatMessage[], steps: AgentStep[], isDone: boolean, currentText: string }) => void,
  sessionMeta?: { id: string; title?: string; createdAt?: number; pinned?: boolean; preferredLang?: 'vi' | 'en' }
): Promise<void> {
  const preferredLang = sessionMeta?.preferredLang;
  const sdkHistory = history
    .filter(h => h.role !== 'system' && !h.isError)
    .map(h => {
      const text = (h.parts || [])
        .map((p: any) => (typeof p?.text === 'string' && !p?.thought ? p.text : ""))
        .join("")
        .trim();
      const fallbackText = h.hasReport && h.hasDashboard
        ? "Report and dashboard generated."
        : h.hasReport
          ? "Report generated."
          : h.hasDashboard
            ? "Dashboard generated."
            : "";
      return {
        role: h.role,
        parts: [{ text: text || fallbackText }],
      };
    })
    .filter(h => h.parts[0].text.length > 0);

  const contents: Content[] = [
    ...sdkHistory,
    { role: "user", parts: [{ text: newMessage }] }
  ];

  const langHint = preferredLang === 'vi'
    ? "\n- Preferred UI language is Vietnamese (Tiếng Việt). Respond and generate report/dashboard text in Vietnamese unless the user specifically writes in English."
    : preferredLang === 'en'
      ? "\n- Preferred UI language is English. Respond and generate report/dashboard text in English unless the user specifically writes in Vietnamese."
      : "";

  const config = {
    tools: tools,
    systemInstruction: `${SYSTEM_INSTRUCTION}${langHint}`,
  };

  let currentHistory = [...history];
  const userMsg: ChatMessage = { role: "user", parts: [{ text: newMessage }], timestamp: new Date() };
  currentHistory.push(userMsg);

  const persistProgress = async (hist: ChatMessage[], currentSteps: AgentStep[]) => {
    void saveChatStateToDB(hist, currentSteps);
    if (sessionMeta?.id) {
      await saveChatSessionToDB({
        id: sessionMeta.id,
        title: deriveChatTitle(hist, sessionMeta.title),
        history: hist,
        agentSteps: currentSteps,
        createdAt: sessionMeta.createdAt || Date.now(),
        updatedAt: Date.now(),
        pinned: sessionMeta.pinned,
      });
    }
  };

  void persistProgress(currentHistory, []);

  let steps: AgentStep[] = [];
  let keepGoing = true;
  let maxSteps = 6;
  let stepCount = 0;
  let finalFullText = "";
  const totalStartTime = performance.now();

  const notify = (isDone: boolean = false, text: string = "") => {
    onUpdate({
      history: currentHistory,
      steps: [...steps],
      isDone,
      currentText: text
    });
  };

  const openStreamWithRetry = async () => {
    const models = [MODEL_NAME, "gemini-3-flash-preview"];
    let lastErr: any;
    for (let i = 0; i < models.length; i++) {
      try {
        return await ai.models.generateContentStream({
          model: models[i],
          contents: contents,
          config: config
        });
      } catch (err: any) {
        lastErr = err;
        if (!isTransientError(err)) throw err;
        await new Promise(r => setTimeout(r, 500 * (i + 1)));
      }
    }
    throw lastErr;
  };

  try {
    while (keepGoing && stepCount < maxSteps) {
      stepCount++;

      let responseStream = await openStreamWithRetry();

      let turnText = "";
      let functionCalls: any[] = [];
      let aggregatedParts: any[] = [];

      const textStepId = Math.random().toString();
      let hasAddedTextStep = false;
      const turnStartTime = performance.now();

      for await (const chunk of responseStream) {
        if (chunk.candidates?.[0]?.content?.parts) {
          aggregatedParts.push(...chunk.candidates[0].content.parts);
        }
        if (chunk.text) {
          if (!hasAddedTextStep) {
            steps.push({ id: textStepId, type: 'text', content: "", status: 'streaming' });
            hasAddedTextStep = true;
          }
          turnText += chunk.text;
          const stepIndex = steps.findIndex(s => s.id === textStepId);
          if (stepIndex > -1) {
            steps[stepIndex].content = turnText;
          }
          finalFullText += chunk.text;
          notify(false, finalFullText);
        }
        if (chunk.functionCalls) {
          functionCalls.push(...chunk.functionCalls);
        }
      }

      const turnEndTime = performance.now();

      if (hasAddedTextStep) {
        const stepIndex = steps.findIndex(s => s.id === textStepId);
        if (stepIndex > -1) {
          steps[stepIndex].status = 'completed';
          steps[stepIndex].latencyMs = turnEndTime - turnStartTime;
        }
        notify(false, finalFullText);
      }

      if (aggregatedParts.length > 0 && functionCalls.length > 0) {
        contents.push({
          role: "model",
          parts: aggregatedParts
        });

        const toolResults = [];

        for (const call of functionCalls) {
          const stepId = call.id || Math.random().toString();
          steps.push({
            id: stepId,
            type: 'tool',
            toolName: call.name,
            toolArgs: call.args,
            status: 'streaming'
          });
          notify(false, finalFullText);

          const toolStartTime = performance.now();
          const output = await executeToolCall(call.name, call.args || {});
          const toolEndTime = performance.now();

          const stepIndex = steps.findIndex(s => s.id === stepId);
          if (stepIndex > -1) {
            steps[stepIndex].status = 'completed';
            steps[stepIndex].result = output;
            steps[stepIndex].latencyMs = toolEndTime - toolStartTime;
          }
          notify(false, finalFullText);

          toolResults.push({
            name: call.name,
            result: output
          });
        }

        const onlyArtifactTools =
          toolResults.length > 0 &&
          toolResults.every(
            tr =>
              tr.result?.success &&
              (tr.name === "generate_yearly_report" || tr.name === "create_operations_dashboard")
          );

        if (onlyArtifactTools) {
          keepGoing = false;
        } else if (toolResults.length > 0) {
          const functionResponseParts = toolResults.map(tr => ({
            functionResponse: {
              name: tr.name,
              response: tr.result
            }
          }));

          contents.push({
            role: "user",
            parts: functionResponseParts
          });
        } else {
          keepGoing = false;
        }
      } else {
        keepGoing = false;
      }
    }

    const generatedReport = steps.some(s => s.type === 'tool' && s.toolName === "generate_yearly_report");
    const generatedDashboard = steps.some(s => s.type === 'tool' && s.toolName === "create_operations_dashboard");

    const modelMsg: ChatMessage = {
      role: "model",
      parts: [{ text: finalFullText || "" }],
      timestamp: new Date(),
      latencyMs: performance.now() - totalStartTime,
      hasReport: generatedReport,
      hasDashboard: generatedDashboard,
      followUpSuggestions: generateFollowUpSuggestions(newMessage, steps, finalFullText, preferredLang),
    };
    currentHistory.push(modelMsg);
    await persistProgress(currentHistory, steps);

    notify(true, "");

  } catch (error: any) {
    console.error("Agent Error:", error);
    const generatedReport = steps.some(s => s.type === 'tool' && s.toolName === "generate_yearly_report" && s.status === 'completed');
    const generatedDashboard = steps.some(s => s.type === 'tool' && s.toolName === "create_operations_dashboard" && s.status === 'completed');

    if (generatedReport || generatedDashboard) {
      const modelMsg: ChatMessage = {
        role: "model",
        parts: [{ text: finalFullText || "" }],
        timestamp: new Date(),
        latencyMs: performance.now() - totalStartTime,
        hasReport: generatedReport,
        hasDashboard: generatedDashboard,
        followUpSuggestions: generateFollowUpSuggestions(newMessage, steps, finalFullText, preferredLang),
      };
      currentHistory.push(modelMsg);
      await persistProgress(currentHistory, steps);
      notify(true, "");
      return;
    }

    const isVi = preferredLang ? preferredLang === 'vi' : isVietnameseText(newMessage);
    const errorMsg: ChatMessage = {
      role: "model",
      parts: [{ text: formatReadableAgentError(error, isVi) }],
      timestamp: new Date(),
      latencyMs: performance.now() - totalStartTime,
      isError: true,
      followUpSuggestions: generateFollowUpSuggestions(newMessage, steps, "", preferredLang),
    };
    currentHistory.push(errorMsg);
    await persistProgress(currentHistory, steps);
    notify(true, "");
  }
}

export async function sendMessageToAgent(
  history: ChatMessage[],
  newMessage: string,
  onToolCall?: (toolCall: ToolCall) => void
): Promise<ChatMessage[]> {
  const sdkHistory = history
    .filter(h => h.role !== 'system')
    .map(h => {
      const { timestamp, latencyMs, groundingMetadata, hasReport, hasDashboard, ...content } = h;
      return content;
    });

  const contents: Content[] = [
    ...sdkHistory,
    { role: "user", parts: [{ text: newMessage }] }
  ];

  const config = {
    tools: tools,
    systemInstruction: SYSTEM_INSTRUCTION,
  };

  let currentHistory = [...history];
  const totalStartTime = performance.now();
  const userMsg: ChatMessage = { role: "user", parts: [{ text: newMessage }], timestamp: new Date() };
  currentHistory.push(userMsg);

  try {
    let result = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: contents,
      config: config
    });

    let keepGoing = true;
    let maxSteps = 6;
    let step = 0;
    const allToolCallRecords: ToolCall[] = [];

    while (keepGoing && step < maxSteps) {
      step++;
      const response = result;
      const functionCalls = response.functionCalls;

      if (functionCalls && functionCalls.length > 0) {
        if (response.candidates && response.candidates[0].content) {
          contents.push(response.candidates[0].content);
        }

        const toolResults = [];

        for (const call of functionCalls) {
          const toolCallRecord: ToolCall = {
            id: call.id || Math.random().toString(),
            name: call.name,
            args: call.args as any,
          };
          allToolCallRecords.push(toolCallRecord);
          if (onToolCall) onToolCall(toolCallRecord);

          const output = await executeToolCall(call.name, call.args || {});

          toolResults.push({
            id: call.id,
            name: call.name,
            result: output
          });
        }

        if (toolResults.length > 0) {
          const functionResponseParts = toolResults.map(tr => ({
            functionResponse: {
              name: tr.name,
              response: tr.result
            }
          }));

          contents.push({
            role: "user",
            parts: functionResponseParts
          });

          result = await ai.models.generateContent({
            model: MODEL_NAME,
            contents: contents,
            config: config
          });
        } else {
          keepGoing = false;
        }
      } else {
        keepGoing = false;
      }
    }

    const generatedReport = allToolCallRecords.some(t => t.name === "generate_yearly_report");
    const generatedDashboard = allToolCallRecords.some(t => t.name === "create_operations_dashboard");

    const modelMsg: ChatMessage = {
      role: "model",
      parts: [{ text: result.text || "" }],
      timestamp: new Date(),
      groundingMetadata: result.candidates?.[0]?.groundingMetadata,
      latencyMs: performance.now() - totalStartTime,
      hasReport: generatedReport,
      hasDashboard: generatedDashboard
    };
    currentHistory.push(modelMsg);

    return currentHistory;

  } catch (error) {
    console.error("Agent Error:", error);
    const errorMsg: ChatMessage = {
      role: "model",
      parts: [{ text: "I encountered an error while processing your request. Please try again." }],
      timestamp: new Date(),
      latencyMs: performance.now() - totalStartTime,
    };
    currentHistory.push(errorMsg);
    return currentHistory;
  }
}
