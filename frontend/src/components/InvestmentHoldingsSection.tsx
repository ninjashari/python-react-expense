import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  Grid,
  IconButton,
  MenuItem,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { Add, Delete, Edit, Link as LinkIcon } from '@mui/icons-material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { investmentsApi } from '../services/api';
import { formatCurrency, formatDate } from '../utils/formatters';
import {
  Account,
  HoldingType,
  HoldingsSummary,
  InvestmentHolding,
  InvestmentHoldingInput,
} from '../types';

const HOLDING_TYPE_LABELS: Record<HoldingType, string> = {
  ppf: 'PPF',
  epf: 'EPF',
  eps: 'EPS (Pension)',
  mutual_fund: 'Mutual Fund',
  fixed_deposit: 'Fixed Deposit',
  recurring_deposit: 'Recurring Deposit',
  stocks: 'Stocks',
  insurance: 'Insurance',
  bonds: 'Bonds',
  other: 'Other',
};

const emptyForm: InvestmentHoldingInput = {
  name: '',
  holding_type: 'mutual_fund',
  institution: '',
  funding_account_id: '',
  link_pattern: '',
  link_any_account: false,
  tracked_account_id: '',
  start_date: '',
  invested_amount: null,
  current_value: null,
  current_value_as_of: '',
  maturity_amount: null,
  maturity_date: '',
  installment_amount: null,
  interest_rate: null,
  status: 'active',
  notes: '',
};

const toPayload = (f: InvestmentHoldingInput): InvestmentHoldingInput => {
  const blank = (v?: string | null) => (v && v.trim() ? v.trim() : null);
  return {
    ...f,
    institution: blank(f.institution),
    link_pattern: blank(f.link_pattern),
    tracked_account_id: blank(f.tracked_account_id),
    start_date: blank(f.start_date),
    current_value_as_of: blank(f.current_value_as_of),
    maturity_date: blank(f.maturity_date),
    notes: blank(f.notes),
  };
};

const numField = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
const parseNum = (s: string) => (s.trim() === '' ? null : Number(s));

const HoldingDialog: React.FC<{
  open: boolean;
  initial: InvestmentHolding | null;
  accounts: Account[];
  onClose: () => void;
}> = ({ open, initial, accounts, onClose }) => {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<InvestmentHoldingInput>(emptyForm);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (initial) {
      const { id, funding_account_name, linked_transaction_count, total_invested, total_redeemed,
        net_invested, value, gain_loss, expected_maturity_gain, ...rest } = initial;
      setForm({ ...emptyForm, ...rest });
    } else {
      setForm(emptyForm);
    }
  }, [open, initial]);

  const set = (field: keyof InvestmentHoldingInput, value: any) => setForm(prev => ({ ...prev, [field]: value }));

  const isTracked = !!form.tracked_account_id;
  const canPreview = !isTracked && !!form.funding_account_id && !!form.link_pattern?.trim();
  const { data: preview, isFetching: previewLoading } = useQuery({
    queryKey: ['holding-link-preview', form.funding_account_id, form.link_pattern, form.link_any_account, form.start_date],
    queryFn: () =>
      investmentsApi.previewHoldingLinks({
        funding_account_id: form.funding_account_id,
        link_pattern: form.link_pattern,
        link_any_account: !!form.link_any_account,
        start_date: form.start_date || null,
      }),
    enabled: open && canPreview,
  });

  const save = useMutation({
    mutationFn: (payload: InvestmentHoldingInput) =>
      initial ? investmentsApi.updateHolding(initial.id, payload) : investmentsApi.createHolding(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['investments-summary'] });
      onClose();
    },
    onError: (e: any) => setError(e?.response?.data?.detail ?? 'Failed to save holding'),
  });

  const handleSave = () => {
    if (!form.name.trim()) return setError('Name is required');
    if (!form.funding_account_id) return setError('Funding account is required');
    save.mutate(toPayload(form));
  };

  const showMaturity = form.holding_type === 'ppf' || form.holding_type === 'fixed_deposit' || form.holding_type === 'recurring_deposit' || form.holding_type === 'bonds' || form.holding_type === 'insurance';

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>{initial ? 'Edit Holding' : 'Add Holding'}</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Grid container spacing={2}>
          <Grid item xs={12} sm={8}>
            <TextField label="Name" value={form.name} onChange={e => set('name', e.target.value)} fullWidth size="small" required />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField select label="Type" value={form.holding_type} onChange={e => set('holding_type', e.target.value)} fullWidth size="small">
              {Object.entries(HOLDING_TYPE_LABELS).map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField label="Institution" value={form.institution ?? ''} onChange={e => set('institution', e.target.value)} fullWidth size="small" />
          </Grid>
          <Grid item xs={12} sm={3}>
            <TextField select label="Status" value={form.status} onChange={e => set('status', e.target.value)} fullWidth size="small">
              <MenuItem value="active">Active</MenuItem>
              <MenuItem value="closed">Closed / Matured</MenuItem>
            </TextField>
          </Grid>
          <Grid item xs={12} sm={3}>
            <TextField label="Interest Rate (% p.a.)" type="number" value={numField(form.interest_rate)} onChange={e => set('interest_rate', parseNum(e.target.value))} fullWidth size="small" />
          </Grid>

          <Grid item xs={12}><Divider><Typography variant="caption">Funding &amp; linked transactions</Typography></Divider></Grid>
          <Grid item xs={12} sm={4}>
            <TextField select label="Funding Account" value={form.funding_account_id} onChange={e => set('funding_account_id', e.target.value)} fullWidth size="small" required>
              {accounts.map(a => <MenuItem key={a.id} value={a.id}>{a.name}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid item xs={12} sm={isTracked ? 5 : 3}>
            <TextField select label="Track Account (optional)" value={form.tracked_account_id ?? ''} onChange={e => set('tracked_account_id', e.target.value)} fullWidth size="small"
              helperText="For PPF etc.: invested = transfers in, value = its balance">
              <MenuItem value=""><em>None</em></MenuItem>
              {accounts.filter(a => a.id !== form.funding_account_id).map(a => <MenuItem key={a.id} value={a.id}>{a.name}</MenuItem>)}
            </TextField>
          </Grid>
          {!isTracked && (
          <Grid item xs={12} sm={3}>
            <TextField
              label="Link transactions whose description contains"
              value={form.link_pattern ?? ''}
              onChange={e => set('link_pattern', e.target.value)}
              fullWidth
              size="small"
              helperText="e.g. folio / FD / RD number; separate alternatives with |. Expense = invested, income = redeemed."
            />
            <FormControlLabel
              control={<Checkbox size="small" checked={!!form.link_any_account} onChange={e => set('link_any_account', e.target.checked)} />}
              label={<Typography variant="caption">Match on all accounts</Typography>}
            />
          </Grid>
          )}
          <Grid item xs={12} sm={3}>
            <TextField label="Start Date" type="date" value={form.start_date ?? ''} onChange={e => set('start_date', e.target.value)} fullWidth size="small" InputLabelProps={{ shrink: true }} />
          </Grid>
          {canPreview ? (
            <Grid item xs={12}>
              <Paper variant="outlined" sx={{ p: 1.5 }}>
                {previewLoading && !preview ? (
                  <Typography variant="body2" color="text.secondary">Finding transactions…</Typography>
                ) : preview ? (
                  <>
                    <Typography variant="body2" fontWeight="medium" gutterBottom>
                      {preview.count} linked transaction{preview.count !== 1 ? 's' : ''} • Invested {formatCurrency(preview.invested)} • Redeemed {formatCurrency(preview.redeemed)}
                    </Typography>
                    <Box sx={{ maxHeight: 160, overflowY: 'auto' }}>
                      {preview.transactions.map(t => (
                        <Typography key={t.id} variant="caption" display="block" color="text.secondary">
                          {formatDate(t.date)} · {t.type === 'expense' ? '−' : '+'}{formatCurrency(t.amount)} · {t.description}
                        </Typography>
                      ))}
                    </Box>
                  </>
                ) : null}
              </Paper>
            </Grid>
          ) : isTracked ? null : (
            <Grid item xs={12} sm={4}>
              <TextField label="Invested Amount (manual)" type="number" value={numField(form.invested_amount)} onChange={e => set('invested_amount', parseNum(e.target.value))} fullWidth size="small" helperText="Used only when no link text is set" />
            </Grid>
          )}

          <Grid item xs={12}><Divider><Typography variant="caption">Value</Typography></Divider></Grid>
          {!isTracked && <>
          <Grid item xs={12} sm={4}>
            <TextField label="Current Value" type="number" value={numField(form.current_value)} onChange={e => set('current_value', parseNum(e.target.value))} fullWidth size="small" helperText="Blank = same as invested" />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField label="Value As Of" type="date" value={form.current_value_as_of ?? ''} onChange={e => set('current_value_as_of', e.target.value)} fullWidth size="small" InputLabelProps={{ shrink: true }} />
          </Grid>
          </>}
          <Grid item xs={12} sm={4}>
            <TextField label="Installment (per month)" type="number" value={numField(form.installment_amount)} onChange={e => set('installment_amount', parseNum(e.target.value))} fullWidth size="small" />
          </Grid>
          {showMaturity && (
            <>
              <Grid item xs={12} sm={4}>
                <TextField label="Maturity Amount" type="number" value={numField(form.maturity_amount)} onChange={e => set('maturity_amount', parseNum(e.target.value))} fullWidth size="small" />
              </Grid>
              <Grid item xs={12} sm={4}>
                <TextField label="Maturity Date" type="date" value={form.maturity_date ?? ''} onChange={e => set('maturity_date', e.target.value)} fullWidth size="small" InputLabelProps={{ shrink: true }} />
              </Grid>
            </>
          )}
          <Grid item xs={12}>
            <TextField label="Notes" value={form.notes ?? ''} onChange={e => set('notes', e.target.value)} fullWidth size="small" multiline minRows={2} />
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={handleSave} disabled={save.isPending}>
          {initial ? 'Save' : 'Add'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

const InvestmentHoldingsSection: React.FC<{
  holdings?: HoldingsSummary;
  accounts: Account[];
  hidden?: boolean;
}> = ({ holdings, accounts, hidden }) => {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<InvestmentHolding | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => investmentsApi.deleteHolding(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['investments-summary'] });
    },
  });

  // Grouped by type (in HOLDING_TYPE_LABELS order), then active before closed, then largest value first.
  const typeOrder = Object.keys(HOLDING_TYPE_LABELS);
  const rank = (t: string) => (typeOrder.indexOf(t) === -1 ? typeOrder.length : typeOrder.indexOf(t));
  const items = [...(holdings?.holdings ?? [])].sort(
    (a, b) =>
      rank(a.holding_type) - rank(b.holding_type) ||
      Number(a.status !== 'active') - Number(b.status !== 'active') ||
      b.value - a.value
  );
  const totals = holdings?.totals;

  const openAdd = () => { setEditing(null); setDialogOpen(true); };
  const openEdit = (h: InvestmentHolding) => { setEditing(h); setDialogOpen(true); };
  const handleDelete = (h: InvestmentHolding) => {
    if (window.confirm(`Delete holding "${h.name}"? Its linked transactions are not affected.`)) remove.mutate(h.id);
  };

  return (
    <Box sx={{ mb: 4 }}>
      <Box display="flex" justifyContent="space-between" alignItems="center" mb={1}>
        <Box>
          <Typography variant="h6">Holdings</Typography>
          <Typography variant="body2" color="text.secondary">
            Standalone investments funded from your accounts. Linked transactions are counted here instead of in the category cash flows below.
          </Typography>
        </Box>
        <Button variant="contained" size="small" startIcon={<Add />} onClick={openAdd}>Add Holding</Button>
      </Box>

      {hidden ? (
        <Alert severity="info">Holdings are hidden while a category filter is active.</Alert>
      ) : (
        <>
          {totals && items.length > 0 && (
            <Grid container spacing={2} sx={{ mb: 2 }}>
              {[
                { label: 'Invested', value: totals.net_invested, color: undefined },
                { label: 'Current Value', value: totals.value, color: undefined },
                { label: 'Gain / Loss', value: totals.gain_loss, color: totals.gain_loss >= 0 ? 'success.main' : 'error.main' },
                { label: 'Value at Maturity / Now', value: totals.expected_maturity_value, color: undefined },
              ].map(c => (
                <Grid item xs={6} md={3} key={c.label}>
                  <Card variant="outlined">
                    <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
                      <Typography variant="caption" color="text.secondary">{c.label}</Typography>
                      <Typography variant="h6" fontWeight="bold" color={c.color}>{formatCurrency(c.value)}</Typography>
                    </CardContent>
                  </Card>
                </Grid>
              ))}
            </Grid>
          )}

          {items.length === 0 ? (
            <Alert severity="info">No holdings yet. Add a mutual fund, FD, RD or other investment to track it here.</Alert>
          ) : (
            <TableContainer component={Paper}>
              <Table size="small">
                <TableHead>
                  <TableRow sx={{ backgroundColor: '#f5f5f5' }}>
                    <TableCell><Typography fontWeight="bold">Holding</Typography></TableCell>
                    <TableCell><Typography fontWeight="bold">Type</Typography></TableCell>
                    <TableCell><Typography fontWeight="bold">Funded From</Typography></TableCell>
                    <TableCell align="right"><Typography fontWeight="bold">Invested</Typography></TableCell>
                    <TableCell align="right"><Typography fontWeight="bold">Current Value</Typography></TableCell>
                    <TableCell align="right"><Typography fontWeight="bold">Gain / Loss</Typography></TableCell>
                    <TableCell align="right"><Typography fontWeight="bold">Maturity</Typography></TableCell>
                    <TableCell><Typography fontWeight="bold">Status</Typography></TableCell>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map(h => {
                    const pct = h.net_invested > 0 ? (h.gain_loss / h.net_invested) * 100 : null;
                    return (
                      <TableRow key={h.id} hover>
                        <TableCell>
                          <Typography variant="body2" fontWeight="medium">{h.name}</Typography>
                          <Typography variant="caption" color="text.secondary">
                            {[h.institution, h.installment_amount ? `${formatCurrency(h.installment_amount)}/month` : null, h.interest_rate != null ? `${h.interest_rate}% p.a.` : null].filter(Boolean).join(' • ')}
                          </Typography>
                        </TableCell>
                        <TableCell><Chip size="small" variant="outlined" label={HOLDING_TYPE_LABELS[h.holding_type] ?? h.holding_type} /></TableCell>
                        <TableCell>
                          <Typography variant="body2">{h.funding_account_name}</Typography>
                          {h.tracked_account_id && (
                            <Tooltip title="Invested = transfers into the tracked account; value = its live balance">
                              <Chip size="small" icon={<LinkIcon />} label={`${h.linked_transaction_count} transfers`} variant="outlined" sx={{ mt: 0.5 }} />
                            </Tooltip>
                          )}
                          {!h.tracked_account_id && h.link_pattern && (
                            <Tooltip title={`Transactions containing "${h.link_pattern}"${h.start_date ? ` from ${formatDate(h.start_date)}` : ''}`}>
                              <Chip size="small" icon={<LinkIcon />} label={`${h.linked_transaction_count} txn${h.linked_transaction_count !== 1 ? 's' : ''}`} variant="outlined" sx={{ mt: 0.5 }} />
                            </Tooltip>
                          )}
                        </TableCell>
                        <TableCell align="right">
                          <Typography variant="body2">{formatCurrency(h.status === 'closed' ? h.total_invested : h.net_invested)}</Typography>
                          {h.total_redeemed > 0 && (
                            <Typography variant="caption" color="text.secondary" display="block">Redeemed {formatCurrency(h.total_redeemed)}</Typography>
                          )}
                        </TableCell>
                        <TableCell align="right">
                          <Typography variant="body2" fontWeight="bold">{h.status === 'closed' ? '—' : formatCurrency(h.value)}</Typography>
                          {h.current_value_as_of && h.status !== 'closed' && (
                            <Typography variant="caption" color="text.secondary" display="block">as of {formatDate(h.current_value_as_of)}</Typography>
                          )}
                        </TableCell>
                        <TableCell align="right">
                          <Typography variant="body2" fontWeight="medium" color={h.gain_loss > 0 ? 'success.main' : h.gain_loss < 0 ? 'error.main' : 'text.secondary'}>
                            {formatCurrency(h.gain_loss)}
                          </Typography>
                          {pct !== null && h.gain_loss !== 0 && (
                            <Typography variant="caption" color="text.secondary" display="block">{pct.toFixed(2)}%</Typography>
                          )}
                        </TableCell>
                        <TableCell align="right">
                          {h.maturity_amount != null || h.maturity_date ? (
                            <>
                              <Typography variant="body2">{h.maturity_amount != null ? formatCurrency(h.maturity_amount) : '—'}</Typography>
                              <Typography variant="caption" color="text.secondary" display="block">
                                {h.maturity_date ? formatDate(h.maturity_date) : ''}
                                {h.expected_maturity_gain != null ? ` (+${formatCurrency(h.expected_maturity_gain)})` : ''}
                              </Typography>
                            </>
                          ) : (
                            <Typography variant="caption" color="text.secondary">—</Typography>
                          )}
                        </TableCell>
                        <TableCell>
                          <Chip size="small" label={h.status} color={h.status === 'active' ? 'success' : 'default'} />
                        </TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          <IconButton size="small" onClick={() => openEdit(h)}><Edit fontSize="small" /></IconButton>
                          <IconButton size="small" onClick={() => handleDelete(h)}><Delete fontSize="small" /></IconButton>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </>
      )}

      <HoldingDialog open={dialogOpen} initial={editing} accounts={accounts} onClose={() => setDialogOpen(false)} />
    </Box>
  );
};

export default InvestmentHoldingsSection;
