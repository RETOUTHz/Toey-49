// supabase-config.js
// ===================================
// Supabase initialization module
// ===================================

const STORAGE_KEY = 'faceclass_supabase_config';

// ⚙️ Hardcoded Config - ใส่ตรงนี้แล้ว ไม่ต้องกรอกในเว็ป
export const DEFAULT_SUPABASE_CONFIG = {
  url: 'https://qoczomrlaxbmuvitnzul.supabase.co',
  anonKey: 'sb_publishable_MxKsP9IhyPRcYebvX-OR6Q_kuW8daom'
};

function loadSavedConfig() {
  let config = { ...DEFAULT_SUPABASE_CONFIG };
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed.url) config.url = parsed.url;
      if (parsed.anonKey) config.anonKey = parsed.anonKey;
    }
  } catch {}
  return config;
}

let supabaseClient = null;

export function initSupabase(config) {
  try {
    const url = (config.url || DEFAULT_SUPABASE_CONFIG.url || '').trim();
    const anonKey = (config.anonKey || DEFAULT_SUPABASE_CONFIG.anonKey || '').trim();

    if (!url || !anonKey) return false;

    // Check if Supabase JS library is loaded
    if (typeof window.supabase === 'undefined' || typeof window.supabase.createClient !== 'function') {
      console.error('Supabase client library not found on window.supabase');
      return false;
    }

    supabaseClient = window.supabase.createClient(url, anonKey);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ url, anonKey }));
    window.__fcSupabase = supabaseClient;
    window.__fcMode = 'supabase';
    return true;
  } catch (e) {
    console.error('Supabase init error:', e);
    return false;
  }
}

export function initDemoMode() {
  window.__fcMode = 'demo';
  window.__fcSupabase = null;
}

export function getSavedConfig() {
  return loadSavedConfig();
}

export function clearSavedConfig() {
  localStorage.removeItem(STORAGE_KEY);
  window.__fcSupabase = null;
  window.__fcMode = 'demo';
}

export { supabaseClient };
