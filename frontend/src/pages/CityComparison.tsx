import React, { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Collapse,
  Grid,
  IconButton,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import { KeyboardArrowDown, KeyboardArrowRight } from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import { Bar, Line } from 'react-chartjs-2';
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import { CityBucket, reportsApi } from '../services/api';
import { usePersistentFilters } from '../hooks/usePersistentFilters';
import { usePageTitle } from '../hooks/usePageTitle';

ChartJS.register(CategoryScale, LinearScale, BarElement, LineElement, PointElement, Tooltip, Legend);

interface PeriodFilters {
  city_a: string;
  a_start: string;
  a_end: string;
  city_b: string;
  b_start: string;
  b_end: string;
  a_rent_by_others: string;
  b_rent_by_others: string;
  car_emi: string;
}

const today = () => new Date().toISOString().slice(0, 10);

const defaultFilters: PeriodFilters = {
  city_a: 'Bengaluru',
  a_start: '2023-06-01',
  a_end: '2025-09-30',
  city_b: 'Pune',
  b_start: '2025-10-01',
  b_end: '',
  // Rent paid by wife, outside this account:
  // Bengaluru Jul - Sep 2025 (3 x 36,000), Pune Oct 2025 - Mar 2026 (6 x 25,000)
  a_rent_by_others: '108000',
  b_rent_by_others: '150000',
  // Car loan EMI is the same wherever you live, so count it every month in both cities
  car_emi: '30551',
};

const COLOR_A = '#2a9d8f';
const COLOR_B = '#e76f51';

const inr = (n: number, digits = 0) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: digits }).format(n);

const compact = (n: number) => {
  const abs = Math.abs(n);
  if (abs >= 1e7) return `₹${(n / 1e7).toFixed(2)}Cr`;
  if (abs >= 1e5) return `₹${(n / 1e5).toFixed(2)}L`;
  if (abs >= 1e3) return `₹${(n / 1e3).toFixed(1)}k`;
  return `₹${n.toFixed(0)}`;
};

const pctChange = (a: number, b: number): number | null => (Math.abs(a) < 1 ? null : ((b - a) / Math.abs(a)) * 100);

const ChangeChip: React.FC<{ a: number; b: number }> = ({ a, b }) => {
  const pct = pctChange(a, b);
  if (pct === null) return <Typography variant="body2" color="text.secondary">new</Typography>;
  if (Math.abs(pct) < 5) return <Chip size="small" label="≈ same" variant="outlined" />;
  // Spending going down is good (green), up is red.
  return (
    <Chip
      size="small"
      label={`${pct > 0 ? '+' : ''}${pct.toFixed(0)}%`}
      color={pct > 0 ? 'error' : 'success'}
      variant="outlined"
    />
  );
};

const BucketRow: React.FC<{ bucket: CityBucket; cityA: string; cityB: string }> = ({ bucket }) => {
  const [open, setOpen] = useState(false);
  const a = bucket.monthly.a ?? 0;
  const b = bucket.monthly.b ?? 0;
  return (
    <>
      <TableRow hover sx={{ cursor: 'pointer' }} onClick={() => setOpen(o => !o)}>
        <TableCell sx={{ width: 40, p: 0.5 }}>
          <IconButton size="small">{open ? <KeyboardArrowDown /> : <KeyboardArrowRight />}</IconButton>
        </TableCell>
        <TableCell sx={{ fontWeight: 500 }}>{bucket.name}</TableCell>
        <TableCell align="right">{inr(bucket.totals.a ?? 0)}</TableCell>
        <TableCell align="right" sx={{ fontWeight: 600 }}>{inr(a)}</TableCell>
        <TableCell align="right">{inr(bucket.totals.b ?? 0)}</TableCell>
        <TableCell align="right" sx={{ fontWeight: 600 }}>{inr(b)}</TableCell>
        <TableCell align="right"><ChangeChip a={a} b={b} /></TableCell>
      </TableRow>
      <TableRow>
        <TableCell colSpan={7} sx={{ p: 0, borderBottom: open ? undefined : 'none' }}>
          <Collapse in={open} unmountOnExit>
            <Table size="small">
              <TableBody>
                {bucket.categories.map(c => (
                  <TableRow key={c.name}>
                    <TableCell sx={{ width: 40 }} />
                    <TableCell sx={{ pl: 4, color: 'text.secondary' }}>{c.name}</TableCell>
                    <TableCell align="right" sx={{ color: 'text.secondary' }}>{inr(c.totals.a ?? 0)}</TableCell>
                    <TableCell />
                    <TableCell align="right" sx={{ color: 'text.secondary' }}>{inr(c.totals.b ?? 0)}</TableCell>
                    <TableCell />
                    <TableCell />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Collapse>
        </TableCell>
      </TableRow>
    </>
  );
};

const CityComparison: React.FC = () => {
  usePageTitle({ title: 'City Comparison' });
  const theme = useTheme();
  const { filters, setFilters } = usePersistentFilters<PeriodFilters>('city-comparison-filters-v4', defaultFilters);
  const params = {
    ...filters,
    b_end: filters.b_end || today(),
    a_rent_by_others: Number(filters.a_rent_by_others) || 0,
    b_rent_by_others: Number(filters.b_rent_by_others) || 0,
    car_emi: Number(filters.car_emi) || 0,
  };

  const { data, isLoading, error } = useQuery({
    queryKey: ['city-comparison', params],
    queryFn: () => reportsApi.getCityComparison(params),
  });

  const cityA = data?.periods[0]?.city ?? filters.city_a;
  const cityB = data?.periods[1]?.city ?? filters.city_b;

  const shown = useMemo(() => (data?.buckets ?? []).filter(b => b.group !== 'excluded'), [data]);
  const core = shown.filter(b => b.group === 'core');
  const other = shown.filter(b => b.group === 'other');

  const gridColor = alpha(theme.palette.text.primary, 0.08);
  const tickColor = theme.palette.text.secondary;

  const barData = useMemo(() => {
    const rows = [...shown].sort((x, y) => (y.monthly.a + y.monthly.b) - (x.monthly.a + x.monthly.b));
    return {
      labels: rows.map(r => r.name),
      datasets: [
        { label: cityA, data: rows.map(r => r.monthly.a), backgroundColor: COLOR_A, borderRadius: 3 },
        { label: cityB, data: rows.map(r => r.monthly.b), backgroundColor: COLOR_B, borderRadius: 3 },
      ],
    };
  }, [shown, cityA, cityB]);

  const lineData = useMemo(() => {
    const months = data?.monthly ?? [];
    const label = (m: string) => {
      const [y, mo] = m.split('-').map(Number);
      return new Date(y, mo - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
    };
    return {
      labels: months.map(m => label(m.month)),
      datasets: [
        {
          label: `Day-to-day living — ${cityA}`,
          data: months.map(m => (m.period === 'a' ? m.core : null)),
          borderColor: COLOR_A,
          backgroundColor: COLOR_A,
          tension: 0.25,
          spanGaps: false,
        },
        {
          label: `Day-to-day living — ${cityB}`,
          data: months.map(m => (m.period === 'b' ? m.core : null)),
          borderColor: COLOR_B,
          backgroundColor: COLOR_B,
          tension: 0.25,
          spanGaps: false,
        },
        {
          label: 'Rent paid',
          data: months.map(m => m.rent),
          borderColor: alpha(theme.palette.text.primary, 0.45),
          backgroundColor: alpha(theme.palette.text.primary, 0.45),
          borderDash: [5, 4],
          pointRadius: 0,
          stepped: true as const,
        },
      ],
    };
  }, [data, cityA, cityB, theme]);

  const set = (k: keyof PeriodFilters) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setFilters(prev => ({ ...prev, [k]: e.target.value }));

  const kpis = data
    ? [
        { label: 'Day-to-day living / month', a: data.core.a.monthly, b: data.core.b.monthly },
        { label: 'All spending / month', a: data.all_spend.a.monthly, b: data.all_spend.b.monthly },
        { label: 'Salary / month', a: data.salary.a.monthly, b: data.salary.b.monthly, neutral: true },
        {
          label: 'Spending as % of salary',
          a: data.salary.a.monthly ? (data.all_spend.a.monthly / data.salary.a.monthly) * 100 : 0,
          b: data.salary.b.monthly ? (data.all_spend.b.monthly / data.salary.b.monthly) * 100 : 0,
          pct: true,
        },
      ]
    : [];

  return (
    <Box sx={{ p: { xs: 1, md: 2 } }}>
      <Typography variant="h5" sx={{ fontWeight: 600, mb: 0.5 }}>
        {cityA} vs {cityB}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Monthly averages of what you spent in each city. Refunds and deposit returns booked as income reduce the
        matching category. Investments, transfers, card bill payments, income tax, family &amp; Panipat money and
        gifts are left out.
      </Typography>

      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Grid container spacing={2}>
          {(['a', 'b'] as const).map(k => (
            <Grid item xs={12} md={6} key={k}>
              <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: k === 'a' ? COLOR_A : COLOR_B, flexShrink: 0 }} />
                <TextField size="small" label="City" value={filters[`city_${k}`]} onChange={set(`city_${k}`)} sx={{ flex: 1.2 }} />
                <TextField size="small" type="date" label="From" InputLabelProps={{ shrink: true }} value={filters[`${k}_start`]} onChange={set(`${k}_start`)} sx={{ flex: 1 }} />
                <TextField size="small" type="date" label="To" InputLabelProps={{ shrink: true }} value={filters[`${k}_end`]} onChange={set(`${k}_end`)} helperText={k === 'b' && !filters.b_end ? 'Blank = today' : undefined} sx={{ flex: 1 }} />
              </Box>
              <TextField
                size="small"
                type="number"
                label="Rent paid by someone else (₹, total for the period)"
                value={filters[`${k}_rent_by_others`]}
                onChange={set(`${k}_rent_by_others`)}
                inputProps={{ min: 0, step: 1000 }}
                fullWidth
                sx={{ mt: 1.5, pl: 2.25 }}
              />
            </Grid>
          ))}
          <Grid item xs={12} md={6}>
            <TextField
              size="small"
              type="number"
              label="Car loan EMI (₹ a month, counted in both cities; 0 = actual payments)"
              value={filters.car_emi}
              onChange={set('car_emi')}
              inputProps={{ min: 0, step: 500 }}
              fullWidth
              sx={{ pl: 2.25 }}
            />
          </Grid>
        </Grid>
      </Paper>

      {isLoading && <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>}
      {error && <Alert severity="error">Could not load the comparison. Is the backend running?</Alert>}

      {data && (
        <>
          <Grid container spacing={2} sx={{ mb: 2 }}>
            {kpis.map(k => (
              <Grid item xs={12} sm={6} lg={3} key={k.label}>
                <Card variant="outlined" sx={{ height: '100%' }}>
                  <CardContent>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{k.label}</Typography>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                      <Box>
                        <Typography variant="caption" sx={{ color: COLOR_A, fontWeight: 600 }}>{cityA}</Typography>
                        <Typography variant="h6">{k.pct ? `${k.a.toFixed(0)}%` : compact(k.a)}</Typography>
                      </Box>
                      <Box sx={{ textAlign: 'right' }}>
                        <Typography variant="caption" sx={{ color: COLOR_B, fontWeight: 600 }}>{cityB}</Typography>
                        <Typography variant="h6">{k.pct ? `${k.b.toFixed(0)}%` : compact(k.b)}</Typography>
                      </Box>
                    </Box>
                    {!k.pct && !k.neutral && <Box sx={{ mt: 1 }}><ChangeChip a={k.a} b={k.b} /></Box>}
                  </CardContent>
                </Card>
              </Grid>
            ))}
          </Grid>

          <Grid container spacing={2} sx={{ mb: 2 }}>
            <Grid item xs={12} lg={6}>
              <Paper variant="outlined" sx={{ p: 2, height: 440 }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>Average per month, by category</Typography>
                <Box sx={{ height: 380 }}>
                  <Bar
                    data={barData}
                    options={{
                      indexAxis: 'y',
                      maintainAspectRatio: false,
                      plugins: {
                        legend: { position: 'top', labels: { color: tickColor } },
                        tooltip: { callbacks: { label: c => `${c.dataset.label}: ${inr(c.parsed.x ?? 0)}` } },
                      },
                      scales: {
                        x: { ticks: { color: tickColor, callback: v => compact(Number(v)) }, grid: { color: gridColor } },
                        y: { ticks: { color: tickColor, font: { size: 11 } }, grid: { display: false } },
                      },
                    }}
                  />
                </Box>
              </Paper>
            </Grid>
            <Grid item xs={12} lg={6}>
              <Paper variant="outlined" sx={{ p: 2, height: 440 }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>Day-to-day living, month by month</Typography>
                <Box sx={{ height: 380 }}>
                  <Line
                    data={lineData as any}
                    options={{
                      maintainAspectRatio: false,
                      interaction: { mode: 'index', intersect: false },
                      plugins: {
                        legend: { position: 'top', labels: { color: tickColor } },
                        tooltip: { callbacks: { label: c => (c.parsed.y == null ? '' : `${c.dataset.label}: ${inr(c.parsed.y)}`) } },
                      },
                      scales: {
                        x: { ticks: { color: tickColor, maxRotation: 0, autoSkip: true, maxTicksLimit: 12 }, grid: { display: false } },
                        y: { ticks: { color: tickColor, callback: v => compact(Number(v)) }, grid: { color: gridColor } },
                      },
                    }}
                  />
                </Box>
              </Paper>
            </Grid>
          </Grid>

          <TableContainer component={Paper} variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell />
                  <TableCell>Category group</TableCell>
                  <TableCell align="right">{cityA} total</TableCell>
                  <TableCell align="right" sx={{ color: COLOR_A, fontWeight: 600 }}>{cityA} / mo</TableCell>
                  <TableCell align="right">{cityB} total</TableCell>
                  <TableCell align="right" sx={{ color: COLOR_B, fontWeight: 600 }}>{cityB} / mo</TableCell>
                  <TableCell align="right">Change</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {[
                  { title: 'Day-to-day living', rows: core, sum: data.core },
                  { title: 'Lifestyle & one-offs', rows: other, sum: null },
                ].map(section => (
                  <React.Fragment key={section.title}>
                    <TableRow sx={{ bgcolor: alpha(theme.palette.primary.main, 0.06) }}>
                      <TableCell colSpan={7} sx={{ fontWeight: 600 }}>{section.title}</TableCell>
                    </TableRow>
                    {section.rows.map(b => <BucketRow key={b.name} bucket={b} cityA={cityA} cityB={cityB} />)}
                    {section.sum && (
                      <TableRow>
                        <TableCell />
                        <TableCell sx={{ fontWeight: 600 }}>Day-to-day living total</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 600 }}>{inr(section.sum.a.total)}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700 }}>{inr(section.sum.a.monthly)}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 600 }}>{inr(section.sum.b.total)}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700 }}>{inr(section.sum.b.monthly)}</TableCell>
                        <TableCell align="right"><ChangeChip a={section.sum.a.monthly} b={section.sum.b.monthly} /></TableCell>
                      </TableRow>
                    )}
                  </React.Fragment>
                ))}
                <TableRow sx={{ bgcolor: alpha(theme.palette.primary.main, 0.1) }}>
                  <TableCell />
                  <TableCell sx={{ fontWeight: 700 }}>All spending</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 600 }}>{inr(data.all_spend.a.total)}</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700 }}>{inr(data.all_spend.a.monthly)}</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 600 }}>{inr(data.all_spend.b.total)}</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700 }}>{inr(data.all_spend.b.monthly)}</TableCell>
                  <TableCell align="right"><ChangeChip a={data.all_spend.a.monthly} b={data.all_spend.b.monthly} /></TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </TableContainer>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
            {data.periods.map(p => `${p.city}: ${p.start} → ${p.end} (${p.months.toFixed(1)} months)`).join(' · ')}.
            Click a row to see its categories. Only transactions in your own account are counted
            {data.periods.some(p => p.rent_paid_by_others > 0) &&
              `, plus rent paid by someone else (${data.periods
                .filter(p => p.rent_paid_by_others > 0)
                .map(p => `${p.city}: ${inr(p.rent_paid_by_others)}`)
                .join(', ')}), which is in Rent & housing but not in the month-by-month chart`}
            {data.car_emi > 0 &&
              `. The car loan EMI is counted at ${inr(data.car_emi)} every month in both cities; car payments of any other amount (booking fees, prepayments) are under Vehicle purchase & one-offs`}
            .
          </Typography>
        </>
      )}
    </Box>
  );
};

export default CityComparison;
