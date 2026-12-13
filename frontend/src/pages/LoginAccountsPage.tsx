import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Plus, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useAppConfig } from '../context/AppConfigContext';
import { PageHeader, Surface, SurfaceHeader, StatusText } from '../components/ui';

export function LoginAccountsPage() {
  const qc = useQueryClient();
  const { pushToast } = useAppConfig();
  const [username,setUsername] = useState('');
  const [displayName,setDisplayName] = useState('');
  const [role,setRole] = useState<'master'|'client'>('master');
  const [password,setPassword] = useState('');
  const query = useQuery({queryKey:['loginAccounts'],queryFn:()=>api.getLoginAccounts(),retry:false});
  const create = useMutation({mutationFn:()=>api.createLoginAccount({username,displayName,role,password}),onSuccess:()=>{
    setUsername('');setDisplayName('');setPassword('');void qc.invalidateQueries({queryKey:['loginAccounts']});
    pushToast({tone:'success',title:'Login account created',detail:'Password is stored as a one-way scrypt hash.'});
  },onError:(e)=>pushToast({tone:'error',title:'Could not create account',detail:e instanceof Error?e.message:'Request failed'})});
  const toggle = useMutation({mutationFn:(v:{id:string;enabled:boolean})=>api.updateLoginAccount(v.id,{enabled:v.enabled}),onSuccess:()=>void qc.invalidateQueries({queryKey:['loginAccounts']})});
  const resetPassword = useMutation({mutationFn:(v:{id:string;password:string})=>api.updateLoginAccount(v.id,{password:v.password}),onSuccess:()=>{void qc.invalidateQueries({queryKey:['loginAccounts']});pushToast({tone:'success',title:'Password reset',detail:'All existing sessions for this account were revoked.'})},onError:(e)=>pushToast({tone:'error',title:'Password reset failed',detail:e instanceof Error?e.message:'Request failed'})});
  const remove = useMutation({mutationFn:(id:string)=>api.deleteLoginAccount(id),onSuccess:()=>{void qc.invalidateQueries({queryKey:['loginAccounts']});pushToast({tone:'success',title:'Account deleted',detail:'Its active device sessions were revoked.'})}});
  const accounts = query.data?.accounts ?? [];
  return <div className="space-y-6">
    <PageHeader title="Master & Client Accounts" description="Create the credentials used to sign in on Master and Client Android apps. Disable or delete accounts to revoke their active sessions." />
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <Surface>
        <SurfaceHeader title="Create login account" subtitle="Each username belongs to exactly one role." />
        <form className="space-y-3 p-4" onSubmit={e=>{e.preventDefault();create.mutate()}}>
          <label className="block text-xs font-medium">Account role
            <select value={role} onChange={e=>setRole(e.target.value as 'master'|'client')} className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-[#0F1115]">
              <option value="master">Master SIM Gateway</option><option value="client">Client Phone</option>
            </select>
          </label>
          <label className="block text-xs font-medium">Display name
            <input required value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="e.g. OnePlus Master" className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-[#0F1115]" />
          </label>
          <label className="block text-xs font-medium">Username
            <input required minLength={3} maxLength={64} pattern="[A-Za-z0-9._-]+" value={username} onChange={e=>setUsername(e.target.value)} placeholder="master01" autoComplete="off" className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-[#0F1115]" />
          </label>
          <label className="block text-xs font-medium">Password <span className="text-zinc-500">(minimum 10 characters)</span>
            <input required minLength={10} maxLength={200} type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="new-password" className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-[#0F1115]" />
          </label>
          <button disabled={create.isPending || password.length<10 || username.trim().length<3 || !displayName.trim()} className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"><Plus className="h-4 w-4"/> {create.isPending?'Creating…':'Create account'}</button>
          <p className="text-[11px] text-zinc-500">Plaintext passwords are not returned or stored. Passwords are scrypt-hashed on the backend.</p>
        </form>
      </Surface>
      <Surface>
        <SurfaceHeader title="Managed accounts" subtitle="Existing accounts and their access state." />
        {query.isLoading?<p className="p-4 text-sm text-zinc-500">Loading accounts…</p>:query.isError?<p className="p-4 text-sm text-red-500">{query.error instanceof Error?query.error.message:'Could not load accounts'}</p>:accounts.length===0?<p className="p-4 text-sm text-zinc-500">No login accounts created yet.</p>:
        <div className="divide-y divide-zinc-200 dark:divide-zinc-800">{accounts.map(a=><div key={a.id} className="flex items-center gap-3 p-4">
          <div className="rounded-lg bg-zinc-100 p-2 dark:bg-zinc-800">{a.role==='master'?<ShieldCheck className="h-5 w-5"/>:<Smartphone className="h-5 w-5"/>}</div>
          <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{a.displayName}</div><div className="text-xs text-zinc-500">@{a.username} · {a.role==='master'?'Master':'Client'}</div></div>
          <StatusText tone={a.enabled?'ok':'error'} label={a.enabled?'Enabled':'Disabled'}/>
          <button title="Reset password" onClick={()=>{const next=window.prompt('Enter a new password (minimum 10 characters)');if(next===null)return;if(next.length<10){pushToast({tone:'error',title:'Password too short',detail:'Use at least 10 characters.'});return;}resetPassword.mutate({id:a.id,password:next});}} className="rounded-md border border-zinc-300 p-2 dark:border-zinc-700"><KeyRound className="h-4 w-4"/></button>
          <button title={a.enabled?'Disable account':'Enable account'} onClick={()=>toggle.mutate({id:a.id,enabled:!a.enabled})} className="rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-zinc-700">{a.enabled?'Disable':'Enable'}</button>
          <button title="Delete account and revoke sessions" onClick={()=>{if(window.confirm('Delete this login account? All its active sessions will be revoked.'))remove.mutate(a.id)}} className="rounded-md border border-red-500/40 p-2 text-red-600"><Trash2 className="h-4 w-4"/></button>
        </div>)}</div>}
      </Surface>
    </div>
    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 text-xs text-zinc-600 dark:text-zinc-300"><KeyRound className="mr-2 inline h-4 w-4"/>Create one Master account for the SIM gateway phone and a Client account for each client phone. Sign in directly in each Android app with its assigned username and password; no pairing code or QR token is used.</div>
  </div>;
}
