import { createClient } from '@supabase/supabase-js'

// The anon key is public by design: what it can read or write is decided by
// the Row Level Security policies on the Supabase project.
export const SUPABASE_URL = 'https://yvlkkgaywihcjndfibca.supabase.co'
export const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl2bGtrZ2F5d2loY2puZGZpYmNhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzUxMjM5OTMsImV4cCI6MjA5MDY5OTk5M30.Hhj2B6zdLg5d8aqt3r8935UqUM76eNu25gFvYTj4Jqg'

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
