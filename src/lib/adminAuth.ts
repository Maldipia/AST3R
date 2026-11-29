// src/lib/adminAuth.ts
// Server-side admin check for API routes. The browser sends the logged-in
// admin's Supabase access token as `Authorization: Bearer <token>`.
import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase';

export async function requireAdmin(req: NextRequest): Promise<{ userId: string } | NextResponse> {
  const header = req.headers.get('authorization') || '';
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const svc = createServiceClient();
  const { data: { user }, error } = await svc.auth.getUser(token);
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: profile } = await svc
    .from('admin_profiles').select('id').eq('id', user.id).maybeSingle();
  if (!profile) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  return { userId: user.id };
}

export function isResponse(x: unknown): x is NextResponse {
  return x instanceof NextResponse;
}
