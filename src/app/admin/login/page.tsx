// src/app/admin/login/page.tsx
'use client';

import { useState }  from 'react';
import { markOwner } from '@/lib/analytics';
import { useRouter } from 'next/navigation';
import { supabase }  from '@/lib/supabase';
import toast         from 'react-hot-toast';

export default function AdminLoginPage() {
  const router = useRouter();
  const [email,    setEmail]    = useState('');
  const [password, setPassword] = useState('');
  const [loading,  setLoading]  = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error) {
      toast.error('Invalid credentials.');
      setLoading(false);
      return;
    }

    // Check admin profile
    const { data: admin } = await supabase
      .from('admin_profiles')
      .select('role')
      .eq('id', data.user.id)
      .single();

    if (!admin) {
      await supabase.auth.signOut();
      toast.error('Access denied. Not an admin account.');
      setLoading(false);
      return;
    }

    toast.success(`Welcome back!`);
    markOwner();
    router.push('/admin');
  };

  return (
    <div className="min-h-screen bg-brand-ivory flex items-center justify-center px-4">
      <div className="w-full max-w-sm bg-white border border-[#E6DED4] rounded-2xl px-7 py-9">

        <div className="text-center mb-8">
          <img src="/brand/ast3r-symbol.png" alt="AST3R" className="h-14 w-auto mx-auto" />
          <p className="text-[#7A6433] text-[11px] font-semibold tracking-[0.12em] uppercase mt-3">Admin</p>
          <div className="w-8 h-px bg-brand-gold mx-auto mt-3" />
        </div>

        <form onSubmit={handleLogin} className="space-y-5">
          <div>
            <label htmlFor="admin-email" className="block text-[13px] font-semibold text-brand-black mb-1.5">Email</label>
            <input id="admin-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@ast3r.store" className="w-full bg-white border border-[#D9D0C5] rounded-lg text-brand-black px-4 py-3 text-sm placeholder:text-[#8A8A8A] focus:outline-none focus:border-brand-green transition-colors" required />
          </div>

          <div>
            <label htmlFor="admin-password" className="block text-[13px] font-semibold text-brand-black mb-1.5">Password</label>
            <input id="admin-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-white border border-[#D9D0C5] rounded-lg text-brand-black px-4 py-3 text-sm placeholder:text-[#8A8A8A] focus:outline-none focus:border-brand-green transition-colors" required />
          </div>

          <button type="submit" disabled={loading}
            className="w-full bg-brand-green text-brand-ivory min-h-[48px] rounded-lg text-sm font-semibold transition-colors hover:bg-brand-orange-light disabled:opacity-50">
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p className="text-center text-xs text-[#5C5C5C] mt-8">AST3R Admin · Secure access</p>
      </div>
    </div>
  );
}
