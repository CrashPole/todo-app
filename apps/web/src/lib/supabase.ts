import { createClient } from '@supabase/supabase-js'

// Same Supabase project and accounts as the classic app. The anon key is public by
// design: Row Level Security decides what each signed-in user can read or write
// (see supabase/migrations/*_kuteos2.sql).
export const SUPABASE_URL = 'https://yvlkkgaywihcjndfibca.supabase.co'
export const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl2bGtrZ2F5d2loY2puZGZpYmNhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzUxMjM5OTMsImV4cCI6MjA5MDY5OTk5M30.Hhj2B6zdLg5d8aqt3r8935UqUM76eNu25gFvYTj4Jqg'

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
