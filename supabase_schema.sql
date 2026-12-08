-- ========================================================
-- FaceClass Attendance System - Supabase Schema
-- ========================================================
-- วิธีใช้:
-- 1. ไปที่ Supabase Dashboard (https://supabase.com/dashboard)
-- 2. เลือกโปรเจกต์ของคุณ -> ไปที่แท็บ SQL Editor (ไอคอนรูป terminal / SQL ซ้ายมือ)
-- 3. คลิก New Query แล้ววางคำสั่งด้านล่างนี้ จากนั้นกด Run (หรือ Ctrl+Enter)
-- ========================================================

-- 1. ตารางข้อมูลนักเรียน (Students)
create table if not exists public.students (
  id text primary key,
  student_id text unique not null,
  name text not null,
  student_class text default '',
  descriptors jsonb default '[]'::jsonb,
  photos jsonb default '[]'::jsonb,
  photo_url text default '',
  created_at timestamptz default now()
);

-- เพิ่มคอลัมน์ photos สำหรับตารางเดิม (รองรับหลายใบหน้าไม่จำกัด)
alter table public.students add column if not exists photos jsonb default '[]'::jsonb;

-- 2. ตารางการเช็คชื่อเข้าเรียน (Attendance - รองรับรายคาบ)
create table if not exists public.attendance (
  id text primary key,
  date_key text not null,
  period_id text default '',
  subject text default '',
  status text default 'present',
  student_id text not null,
  name text not null,
  student_class text default '',
  time text not null,
  timestamp timestamptz default now(),
  photo_url text default '',
  note text default ''
);

-- เพิ่มคอลัมน์เพิ่มเติมสำหรับตารางเดิม
alter table public.attendance add column if not exists note text default '';
alter table public.attendance add column if not exists period_id text default '';
alter table public.attendance add column if not exists subject text default '';
alter table public.attendance add column if not exists status text default 'present';

-- สร้าง index สำหรับค้นหาตามวันที่และรหัสนักเรียน
create index if not exists idx_attendance_date_key on public.attendance(date_key);
create index if not exists idx_attendance_student_id on public.attendance(student_id);

-- 3. ตั้งค่าความปลอดภัย Row Level Security (RLS)
alter table public.students enable row level security;
alter table public.attendance enable row level security;

-- อนุญาตให้อ่านและเขียนผ่าน Anon Key
drop policy if exists "Allow public access to students" on public.students;
create policy "Allow public access to students"
  on public.students for all
  using (true)
  with check (true);

drop policy if exists "Allow public access to attendance" on public.attendance;
create policy "Allow public access to attendance"
  on public.attendance for all
  using (true)
  with check (true);
