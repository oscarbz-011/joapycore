'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { branchesApi } from '@/lib/api/branches';
import { treasuryApi, type FinancialAccount } from '@/lib/api/treasury';
import { ACCOUNT_TYPE_LABELS, TREASURY_PATH } from '@/lib/treasury';
import { RequirePermission } from '@/components/require-permission';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';

export default function EditTreasuryAccountPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const back = () => router.push(`${TREASURY_PATH}/accounts/${id}`);
  const { data: account, isLoading, error } = useQuery({
    queryKey: ['treasury-account', id],
    queryFn: () => treasuryApi.getAccount(id),
  });

  return (
    <div>
      <div className="mb-6 flex items-center gap-3">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={back} aria-label="Volver">
          <ArrowLeft size={18} />
        </Button>
        <div>
          <h1 className="text-2xl font-semibold text-foreground">{account?.name ?? 'Cuenta'}</h1>
          {account && (
            <p className="mt-1 text-sm text-muted-foreground">
              {ACCOUNT_TYPE_LABELS[account.type]} · {account.currency}
            </p>
          )}
        </div>
      </div>

      <RequirePermission
        permission="treasury:manage"
        fallback={<p className="py-16 text-center text-sm text-muted-foreground">No tenés permiso para editar cuentas.</p>}
      >
        {isLoading && <div className="py-16 text-center text-sm text-muted-foreground">Cargando…</div>}
        {error && (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {apiErrorMessage(error, 'No se pudo cargar la cuenta')}
          </div>
        )}
        {account && <AccountEditForm key={account.id} account={account} onDone={back} />}
      </RequirePermission>
    </div>
  );
}

function AccountEditForm({ account, onDone }: Readonly<{ account: FinancialAccount; onDone: () => void }>) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(account.name);
  const [branchId, setBranchId] = useState<string | null>(account.branchId);
  const [bankName, setBankName] = useState(account.bankName ?? '');
  const [accountNumber, setAccountNumber] = useState(account.accountNumber ?? '');
  const [isActive, setIsActive] = useState(account.isActive);
  const [error, setError] = useState('');
  const { data: branches = [] } = useQuery({ queryKey: ['branches'], queryFn: branchesApi.listBranches });
  const isBank = account.type === 'BANK';

  const save = useMutation({
    mutationFn: () =>
      treasuryApi.updateAccount(account.id, {
        name: name.trim(),
        branchId,
        bankName: bankName.trim() || null,
        accountNumber: accountNumber.trim() || null,
        isActive,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['treasury-accounts'] });
      await queryClient.invalidateQueries({ queryKey: ['treasury-account', account.id] });
      onDone();
    },
    onError: (err) => setError(apiErrorMessage(err, 'No se pudo guardar la cuenta')),
  });

  const problem = !name.trim() ? 'Poné un nombre a la cuenta' : isBank && !bankName.trim() ? 'Indicá el banco' : null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError('');
        save.mutate();
      }}
    >
      <Card className="space-y-4 p-6">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="account-name">Nombre *</Label>
            <Input id="account-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label>Sucursal</Label>
            <Select value={branchId ?? 'none'} onValueChange={(v) => setBranchId(v && v !== 'none' ? v : null)}>
              <SelectTrigger className="w-full" aria-label="Sucursal">
                <span className="flex-1 truncate text-left text-sm">
                  {branches.find((b) => b.id === branchId)?.name ?? account.branch?.name ?? 'Todas las sucursales'}
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Todas las sucursales</SelectItem>
                {branches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {isBank && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="bank-name">Banco *</Label>
                <Input id="bank-name" value={bankName} maxLength={120} onChange={(e) => setBankName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="account-number">Número de cuenta</Label>
                <Input
                  id="account-number"
                  value={accountNumber}
                  maxLength={60}
                  onChange={(e) => setAccountNumber(e.target.value)}
                />
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Checkbox id="account-active" checked={isActive} onCheckedChange={(checked) => setIsActive(checked)} />
              <Label htmlFor="account-active">Cuenta activa</Label>
            </div>
            <p className="text-xs text-muted-foreground">Una cuenta inactiva ya no se ofrece para cobrar, pagar ni transferir.</p>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onDone}>
              Cancelar
            </Button>
            <Button type="submit" disabled={save.isPending || problem !== null}>
              {save.isPending ? 'Guardando…' : 'Guardar cambios'}
            </Button>
          </div>
        </div>

        {(error || problem) && (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error || problem}
          </div>
        )}
      </Card>
    </form>
  );
}
