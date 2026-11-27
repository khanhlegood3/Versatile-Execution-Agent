/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

const DB_NAME = "ops_agent_indexeddb";
const DB_VERSION = 2;

const STORES = {
  CHAT_STATE: "chat_state",
  CHAT_SESSIONS: "chat_sessions",
  DASHBOARDS: "dashboards",
  REPORTS: "reports",
  ORDER_OVERRIDES: "order_overrides",
  CUSTOMER_RESPONSES: "customer_responses",
  CUSTOM_ORDERS: "custom_orders",
  CUSTOM_REVIEWS: "custom_reviews",
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is not available"));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.CHAT_STATE)) {
        db.createObjectStore(STORES.CHAT_STATE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.CHAT_SESSIONS)) {
        db.createObjectStore(STORES.CHAT_SESSIONS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.DASHBOARDS)) {
        db.createObjectStore(STORES.DASHBOARDS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.REPORTS)) {
        db.createObjectStore(STORES.REPORTS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.ORDER_OVERRIDES)) {
        db.createObjectStore(STORES.ORDER_OVERRIDES, { keyPath: "order_id" });
      }
      if (!db.objectStoreNames.contains(STORES.CUSTOMER_RESPONSES)) {
        db.createObjectStore(STORES.CUSTOMER_RESPONSES, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.CUSTOM_ORDERS)) {
        db.createObjectStore(STORES.CUSTOM_ORDERS, { keyPath: "order_id" });
      }
      if (!db.objectStoreNames.contains(STORES.CUSTOM_REVIEWS)) {
        db.createObjectStore(STORES.CUSTOM_REVIEWS, { keyPath: "review_id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });

  return dbPromise;
}

async function putRecord(storeName: string, value: any): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn(`[IndexedDB] Failed to put in ${storeName}:`, err);
  }
}

async function putManyRecords(storeName: string, values: any[]): Promise<void> {
  if (!values.length) return;
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      for (const val of values) {
        store.put(val);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn(`[IndexedDB] Failed to putMany in ${storeName}:`, err);
  }
}

async function getRecord<T = any>(storeName: string, key: string): Promise<T | undefined> {
  try {
    const db = await openDatabase();
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn(`[IndexedDB] Failed to get from ${storeName}:`, err);
    return undefined;
  }
}

async function getAllRecords<T = any>(storeName: string): Promise<T[]> {
  try {
    const db = await openDatabase();
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn(`[IndexedDB] Failed to getAll from ${storeName}:`, err);
    return [];
  }
}

async function deleteRecord(storeName: string, key: string): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn(`[IndexedDB] Failed to delete from ${storeName}:`, err);
  }
}

export interface PersistedChatState {
  id: string;
  history: any[];
  agentSteps: any[];
  updatedAt: number;
}

export interface ChatSession {
  id: string;
  title: string;
  history: any[];
  agentSteps: any[];
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
}

function serializeHistory(history: any[]): any[] {
  return (history || []).map((msg) => ({
    ...msg,
    timestamp: msg.timestamp instanceof Date ? msg.timestamp.toISOString() : msg.timestamp,
  }));
}

function deserializeHistory(history: any[]): any[] {
  return (history || []).map((msg: any) => ({
    ...msg,
    timestamp: msg.timestamp ? new Date(msg.timestamp) : new Date(),
  }));
}

export function deriveChatTitle(history: any[], existingTitle?: string): string {
  if (existingTitle && existingTitle !== "Cuộc trò chuyện mới" && existingTitle !== "New Chat") {
    return existingTitle;
  }
  const firstUser = (history || []).find((m: any) => m.role === "user");
  const text = firstUser?.parts?.map((p: any) => p.text || "").join("").trim();
  if (!text) return "Cuộc trò chuyện mới";
  return text.length > 52 ? `${text.slice(0, 52)}...` : text;
}

export async function saveChatStateToDB(history: any[], agentSteps: any[]): Promise<void> {
  await putRecord(STORES.CHAT_STATE, {
    id: "default",
    history: serializeHistory(history),
    agentSteps: agentSteps || [],
    updatedAt: Date.now(),
  });
}

export async function loadChatStateFromDB(): Promise<{ history: any[]; agentSteps: any[] }> {
  const record = await getRecord<PersistedChatState>(STORES.CHAT_STATE, "default");
  if (!record) return { history: [], agentSteps: [] };
  return {
    history: deserializeHistory(record.history),
    agentSteps: record.agentSteps || [],
  };
}

export async function clearChatStateFromDB(): Promise<void> {
  await saveChatStateToDB([], []);
}

export async function saveChatSessionToDB(session: ChatSession): Promise<ChatSession> {
  const now = Date.now();
  const payload: ChatSession = {
    id: session.id,
    title: deriveChatTitle(session.history, session.title),
    history: serializeHistory(session.history),
    agentSteps: session.agentSteps || [],
    createdAt: session.createdAt || now,
    updatedAt: session.updatedAt || now,
    pinned: Boolean(session.pinned),
  };
  await putRecord(STORES.CHAT_SESSIONS, payload);
  return {
    ...payload,
    history: deserializeHistory(payload.history),
  };
}

export async function loadChatSessionsFromDB(): Promise<ChatSession[]> {
  const rows = await getAllRecords<ChatSession>(STORES.CHAT_SESSIONS);
  return rows
    .map((s) => ({
      ...s,
      history: deserializeHistory(s.history),
      agentSteps: s.agentSteps || [],
      pinned: Boolean(s.pinned),
    }))
    .sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) {
        return a.pinned ? -1 : 1;
      }
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
}

export async function deleteChatSessionFromDB(id: string): Promise<void> {
  await deleteRecord(STORES.CHAT_SESSIONS, id);
}

export async function saveActiveSessionIdToDB(sessionId: string | null): Promise<void> {
  await putRecord(STORES.CHAT_STATE, {
    id: "active_meta",
    activeSessionId: sessionId,
    updatedAt: Date.now(),
  });
}

export async function loadActiveSessionIdFromDB(): Promise<string | null> {
  const rec = await getRecord<{ id: string; activeSessionId?: string | null }>(STORES.CHAT_STATE, "active_meta");
  return rec?.activeSessionId || null;
}

export async function saveDashboardToDB(dashboard: any): Promise<any> {
  const id = dashboard._id || `dash_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const createdAt = dashboard._createdAt || Date.now();
  const payload = {
    id,
    createdAt,
    data: { ...dashboard, _id: id, _createdAt: createdAt },
  };
  await putRecord(STORES.DASHBOARDS, payload);
  return payload.data;
}

export async function loadDashboardsFromDB(): Promise<any[]> {
  const rows = await getAllRecords<{ id: string; createdAt: number; data: any }>(STORES.DASHBOARDS);
  return rows
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    .map((r) => ({ ...r.data, _id: r.id, _createdAt: r.createdAt }));
}

export async function deleteDashboardFromDB(id: string): Promise<void> {
  await deleteRecord(STORES.DASHBOARDS, id);
}

export async function saveReportToDB(report: any): Promise<any> {
  const id = report._id || `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const createdAt = report._createdAt || Date.now();
  const payload = {
    id,
    createdAt,
    data: { ...report, _id: id, _createdAt: createdAt },
  };
  await putRecord(STORES.REPORTS, payload);
  return payload.data;
}

export async function loadReportsFromDB(): Promise<any[]> {
  const rows = await getAllRecords<{ id: string; createdAt: number; data: any }>(STORES.REPORTS);
  return rows
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    .map((r) => ({ ...r.data, _id: r.id, _createdAt: r.createdAt }));
}

export async function deleteReportFromDB(id: string): Promise<void> {
  await deleteRecord(STORES.REPORTS, id);
}

export async function saveOrderStatusOverrideToDB(order_id: string, status: string): Promise<void> {
  await putRecord(STORES.ORDER_OVERRIDES, { order_id, status, updatedAt: Date.now() });
}

export async function loadOrderStatusOverridesFromDB(): Promise<Record<string, string>> {
  const rows = await getAllRecords<{ order_id: string; status: string }>(STORES.ORDER_OVERRIDES);
  const map: Record<string, string> = {};
  for (const row of rows) {
    if (row.order_id && row.status) {
      map[row.order_id] = row.status;
    }
  }
  return map;
}

export async function saveCustomOrdersToDB(orders: any[]): Promise<void> {
  await putManyRecords(STORES.CUSTOM_ORDERS, orders);
}

export async function loadCustomOrdersFromDB(): Promise<any[]> {
  return getAllRecords<any>(STORES.CUSTOM_ORDERS);
}

export async function saveCustomReviewsToDB(reviews: any[]): Promise<void> {
  await putManyRecords(STORES.CUSTOM_REVIEWS, reviews);
}

export async function loadCustomReviewsFromDB(): Promise<any[]> {
  return getAllRecords<any>(STORES.CUSTOM_REVIEWS);
}

export async function saveCustomerResponseToDB(response: any): Promise<void> {
  const id = `resp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await putRecord(STORES.CUSTOMER_RESPONSES, { id, createdAt: Date.now(), data: response });
}
