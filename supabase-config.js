/**
 * Supabase 預設連線設定 (supabase-config.js)
 *
 * 💡 填入這裡後上傳 GitHub，以後任何手機／電腦打開網址都免貼網址，直接登入即可使用！
 * 🔒 安全說明：Supabase 的 Project URL 與 Publishable / Anon Key 本就設計給前端公開使用；
 *    真正的資料保護由 supabase_schema.sql 裡的 Row-Level Security (RLS) 把關，
 *    未登入帳號完全無法讀寫你的任何旅程資料。
 *
 * 如果不想寫在這裡，也可以留空，直接在網頁右上角點「☁️」輸入連線資訊！
 */
window.SUPABASE_DEFAULT_CONFIG = {
  url: "https://vineflfrraoybjvcyvjk.supabase.co/rest/v1/",     // 例："https://abcdefghijklmno.supabase.co"
  anonKey: "sb_publishable_LofBaqeVDeAhPknS5lXyNg_-M1t0wtL"  // 例："eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." 或 "sb_publishable_..."
};
