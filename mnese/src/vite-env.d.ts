/// <reference types="vite/client" />

interface Window {
  __MNESE_RUNTIME_CONFIG__?: {
    VITE_SUPABASE_URL?: string;
    VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  };
}
