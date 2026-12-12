'use client';

import { useMemo, useState, useRef } from 'react';
import Link from 'next/link';
import { UploadCloud } from 'lucide-react';
import { formatStayDateTime } from '@/lib/date-range';

interface MonthlySummary {
  yearMonth: string;
  monthLabel: string;
  bookings: number;
  nights: number;
  grossRevenue: number;
  cleaningFees: number;
  jamaicaTaxes: number;
  texasTaxes: number;
  managementFees: number;
  ownerProceeds: number;
  directBookings: number;
  vrboBookings: number;
  vrboGrossRevenue?: number;
  vrboPayouts?: number;
  expenses?: number;
  bookingsList?: Array<{
    id: number;
    guestName: string;
    startDate: string;
    endDate: string;
    source: string;
    gross?: number;
  }>;
}

interface YearlyData {
  bookings: number;
  nights: number;
  grossRevenue: number;
  ownerProceeds: number;
  managementFees: number;
  vrboGrossRevenue?: number;
  vrboPayouts?: number;
  expenses?: number;
}

interface UnmatchedPayout {
  reservationId: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  payout: number;
  grossBookingAmount: number;
  bookingStatus: string | null;
  nights: number;
}

interface MatchCandidate {
  id: number;
  guestName: string;
  startDate: string;
  endDate: string;
  status: string;
  hasLinkedPayout: boolean;
  linkedPayout: number | null;
}

interface ReportsClientProps {
  monthlySummaries: MonthlySummary[];
  yearlyData: YearlyData;
  currentYear: number;
  unmatchedPayouts: UnmatchedPayout[];
  matchCandidates: MatchCandidate[];
}

function formatUtcDate(isoDate: string) {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function StatCard({
  label,
  value,
  valueClassName,
}: {
  label: string;
  value: string;
  valueClassName: string;
}) {
  return (
    <div className="@container min-w-0 bg-white rounded-2xl border p-4">
      <div className="text-xs text-slate-500 leading-snug">{label}</div>
      <div
        className={`mt-1 font-semibold tabular-nums leading-none ${valueClassName}`}
        style={{ fontSize: 'clamp(1rem, 18cqi, 1.5rem)' }}
      >
        {value}
      </div>
    </div>
  );
}

function daysBetween(a: string, b: string) {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  const ms =
    Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad);
  return Math.round(ms / (1000 * 60 * 60 * 24));
}

export default function ReportsClient({
  monthlySummaries,
  yearlyData,
  currentYear,
  unmatchedPayouts: initialUnmatched,
  matchCandidates,
}: ReportsClientProps) {
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<any>(null);
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [unmatchedPayouts, setUnmatchedPayouts] = useState(initialUnmatched);
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [matchingId, setMatchingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [matchMessage, setMatchMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Get available years from data
  const availableYears = Array.from(
    new Set(monthlySummaries.map((m) => parseInt(m.yearMonth.split('-')[0])))
  ).sort((a, b) => b - a);

  // Filter by selected year
  const filteredMonths = monthlySummaries.filter((m) =>
    m.yearMonth.startsWith(String(selectedYear))
  );

  // Calculate totals for selected year (include VRBO if present)
  const yearTotals = filteredMonths.reduce(
    (acc, m) => {
      acc.bookings += m.bookings;
      acc.nights += m.nights;
      acc.grossRevenue += m.grossRevenue;
      acc.cleaningFees += m.cleaningFees;
      acc.totalTaxes += m.jamaicaTaxes + m.texasTaxes;
      acc.managementFees += m.managementFees;
      acc.ownerProceeds += m.ownerProceeds;
      acc.vrboPayouts = (acc.vrboPayouts || 0) + (m.vrboPayouts || 0);
      acc.expenses = (acc.expenses || 0) + (m.expenses || 0);
      return acc;
    },
    {
      bookings: 0,
      nights: 0,
      grossRevenue: 0,
      cleaningFees: 0,
      totalTaxes: 0,
      managementFees: 0,
      ownerProceeds: 0,
      vrboPayouts: 0,
      expenses: 0,
    }
  );

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
    }).format(amount || 0);
  };

  const rankedCandidates = useMemo(() => {
    const byPayout: Record<string, MatchCandidate[]> = {};
    for (const payout of unmatchedPayouts) {
      byPayout[payout.reservationId] = [...matchCandidates]
        .map((c) => ({
          candidate: c,
          score:
            Math.abs(daysBetween(payout.checkIn, c.startDate)) +
            Math.abs(daysBetween(payout.checkOut, c.endDate)),
        }))
        .sort((a, b) => {
          if (a.score !== b.score) return a.score - b.score;
          return b.candidate.startDate.localeCompare(a.candidate.startDate);
        })
        .map((x) => x.candidate);
    }
    return byPayout;
  }, [unmatchedPayouts, matchCandidates]);

  const handleManualMatch = async (
    reservationId: string,
    bookingRequestIdOverride?: string
  ) => {
    const raw = bookingRequestIdOverride || selections[reservationId];
    if (!raw) {
      setMatchMessage({ type: 'error', text: 'Select a booking first.' });
      return;
    }

    setMatchingId(reservationId);
    setMatchMessage(null);

    try {
      const res = await fetch('/api/admin/reports/vrbo-match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reservationId,
          bookingRequestId: parseInt(raw, 10),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setMatchMessage({
          type: 'error',
          text: data.error || 'Match failed',
        });
        return;
      }

      setUnmatchedPayouts((prev) =>
        prev.filter((p) => p.reservationId !== reservationId)
      );
      setSelections((prev) => {
        const next = { ...prev };
        delete next[reservationId];
        return next;
      });
      setMatchMessage({
        type: 'success',
        text: data.message || 'Matched. Reload to refresh report totals.',
      });
    } catch {
      setMatchMessage({ type: 'error', text: 'Match failed. Please try again.' });
    } finally {
      setMatchingId(null);
    }
  };

  const handleDeleteUnmatched = async (reservationId: string) => {
    const confirmed = window.confirm(
      `Delete ${reservationId} and remember this ID so future VRBO uploads skip it?`
    );
    if (!confirmed) return;

    setDeletingId(reservationId);
    setMatchMessage(null);

    try {
      const res = await fetch('/api/admin/reports/vrbo-ignore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reservationId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setMatchMessage({
          type: 'error',
          text: data.error || 'Delete failed',
        });
        return;
      }

      setUnmatchedPayouts((prev) =>
        prev.filter((p) => p.reservationId !== reservationId)
      );
      setSelections((prev) => {
        const next = { ...prev };
        delete next[reservationId];
        return next;
      });
      setImportResult((prev: any) => {
        if (!prev?.unmatched?.length) return prev;
        return {
          ...prev,
          unmatched: prev.unmatched.filter((id: string) => id !== reservationId),
        };
      });
      setMatchMessage({
        type: 'success',
        text:
          data.message ||
          `Deleted ${reservationId}. Reload to refresh report totals.`,
      });
    } catch {
      setMatchMessage({ type: 'error', text: 'Delete failed. Please try again.' });
    } finally {
      setDeletingId(null);
    }
  };

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    setImportResult(null);

    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await fetch('/api/admin/reports/vrbo-import', {
        method: 'POST',
        body: formData,
      });

      let data: any;
      try {
        data = await res.json();
      } catch {
        data = {
          success: false,
          error: `Upload failed (HTTP ${res.status}). Response was not JSON.`,
        };
      }

      if (!res.ok && !data.error && !data.message) {
        data = {
          ...data,
          success: false,
          error: data.error || `Upload failed (HTTP ${res.status})`,
        };
      }

      setImportResult(data);
    } catch (err) {
      setImportResult({ success: false, error: 'Upload failed. Please try again.' });
    } finally {
      setUploading(false);
    }
  };

  const handleVrboImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileUpload(file);
    }
    // allow selecting the same file again
    e.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);

    const file = e.dataTransfer.files?.[0];
    if (file) {
      // basic validation
      if (file.name.endsWith('.csv') || file.name.endsWith('.tsv') || file.type.includes('csv') || file.type.includes('text')) {
        handleFileUpload(file);
      } else {
        setImportResult({ success: false, error: 'Please upload a .csv or .tsv file.' });
      }
    }
  };

  const triggerFileSelect = () => {
    fileInputRef.current?.click();
  };

  return (
    <div className="space-y-6 min-w-0">
      {/* VRBO CSV Import */}
      <div className="bg-white rounded-2xl border p-6">
        <h3 className="font-semibold text-slate-900 mb-2">Import VRBO Payout CSV</h3>
        <p className="text-sm text-slate-600 mb-3">
          Upload a VRBO <strong>Payout Summary Report</strong> CSV (recommended) or Payment Data export.
          Summary columns: Gross booking amount / Deductions / Payout. Matching is by check-in + check-out dates
          (e.g. Terence Jul 10–12, Bette Jul 15–22). Payment Data files with multiple Rent/loyalty rows are also supported.
          After upload, expand Debug if anything looks off.
        </p>
        <div
          onClick={triggerFileSelect}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`mt-2 border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all ${isDragging ? 'border-emerald-500 bg-emerald-50' : 'border-slate-300 hover:border-slate-400 bg-white'} ${uploading ? 'pointer-events-none opacity-60' : ''}`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,text/csv"
            onChange={handleVrboImport}
            className="hidden"
          />

          <div className="flex flex-col items-center">
            <UploadCloud className="h-10 w-10 text-slate-400 mb-3" />
            <p className="font-medium text-slate-700">Drop your VRBO CSV here</p>
            <p className="text-sm text-slate-500 mt-1">or click anywhere in this box to choose a file</p>
            <p className="text-[10px] text-slate-400 mt-2">Accepts .csv and .tsv files exported from VRBO Owner portal</p>
          </div>
        </div>

        {uploading && (
          <div className="mt-2 text-sm text-emerald-600 flex items-center gap-2">
            <span>Uploading and matching...</span>
          </div>
        )}

        {importResult && (
          <div className={`mt-3 p-3 rounded-xl text-sm border ${importResult.success ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'}`}>
            <div>{importResult.message || importResult.error}</div>
            {importResult.skipped?.length > 0 && (
              <div className="mt-1.5 text-xs opacity-80">
                Skipped:<br />
                {importResult.skipped.slice(0, 8).join(', ')}{importResult.skipped.length > 8 ? ' ...' : ''}
              </div>
            )}
            {importResult.unmatched?.length > 0 && (
              <div className="mt-1.5 text-xs opacity-80">
                Unmatched CSV rows (no matching VRBO booking by date):<br />
                {importResult.unmatched.slice(0, 8).join(', ')}{importResult.unmatched.length > 8 ? ' ...' : ''}
              </div>
            )}
            {importResult.errors?.length > 0 && (
              <div className="mt-1.5 text-xs opacity-80">
                Errors:<br />
                {importResult.errors.slice(0, 8).join(', ')}{importResult.errors.length > 8 ? ' ...' : ''}
              </div>
            )}
            {importResult.debug && (
              <details className="mt-2 text-[10px]">
                <summary className="cursor-pointer">Debug (click to see parsed dates, keys, and VRBO bookings)</summary>
                <pre className="mt-1 bg-white p-1 rounded overflow-auto max-h-64 text-[9px]">{JSON.stringify(importResult.debug, null, 2)}</pre>
              </details>
            )}
            <div className="mt-1 text-[9px] opacity-70">
              Tip: Expand Debug to compare CSV check-in/out dates with VRBO bookings in the database. Cancelled stays with no calendar booking will show as unmatched — that is expected.
            </div>
            {importResult.success && (
              <button 
                onClick={() => window.location.reload()} 
                className="mt-2 text-xs underline hover:no-underline"
              >
                Reload page to see updated reports
              </button>
            )}
          </div>
        )}
      </div>

      {/* Manual match for unmatched payouts */}
      <div className="bg-white rounded-2xl border p-6">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 mb-3">
          <div>
            <h3 className="font-semibold text-slate-900">Manual VRBO Match</h3>
            <p className="text-sm text-slate-600 mt-1">
              Payouts that did not auto-match by date. Pick the calendar booking to link
              (iCal has no HA- reservation ID), or delete an entry to ignore that
              reservation ID on future uploads. Dates below are calendar days in UTC.
            </p>
          </div>
          <div className="text-sm text-slate-500 shrink-0">
            {unmatchedPayouts.length} unmatched
          </div>
        </div>

        {matchMessage && (
          <div
            className={`mb-4 p-3 rounded-xl text-sm border ${
              matchMessage.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {matchMessage.text}
            {matchMessage.type === 'success' && (
              <button
                onClick={() => window.location.reload()}
                className="ml-2 underline hover:no-underline"
              >
                Reload reports
              </button>
            )}
          </div>
        )}

        {unmatchedPayouts.length === 0 ? (
          <p className="text-sm text-slate-500">All imported payouts are linked to a booking.</p>
        ) : (
          <div className="space-y-4">
            {unmatchedPayouts.map((payout) => {
              const candidates = rankedCandidates[payout.reservationId] || matchCandidates;
              const suggested = candidates[0];
              const selected =
                selections[payout.reservationId] ||
                (suggested && !suggested.hasLinkedPayout ? String(suggested.id) : '');

              return (
                <div
                  key={payout.reservationId}
                  className="border rounded-xl p-4 flex flex-col gap-3 lg:flex-row lg:items-end"
                >
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-slate-900">{payout.guestName}</div>
                    <div className="text-sm text-slate-600 mt-0.5">
                      {formatUtcDate(payout.checkIn)} – {formatUtcDate(payout.checkOut)}
                      {payout.nights ? ` · ${payout.nights} nights` : ''}
                      {payout.bookingStatus ? ` · ${payout.bookingStatus}` : ''}
                    </div>
                    <div className="text-xs text-slate-500 mt-1 font-mono">
                      {payout.reservationId}
                    </div>
                    <div className="text-sm font-medium text-slate-900 mt-2">
                      Payout {formatCurrency(payout.payout)}
                      <span className="text-slate-500 font-normal">
                        {' '}
                        (gross {formatCurrency(payout.grossBookingAmount)})
                      </span>
                    </div>
                  </div>

                  <div className="flex-1 w-full lg:max-w-md">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Link to booking
                    </label>
                    <select
                      value={selected}
                      onChange={(e) =>
                        setSelections((prev) => ({
                          ...prev,
                          [payout.reservationId]: e.target.value,
                        }))
                      }
                      className="w-full border rounded-lg px-3 py-2 text-sm bg-white"
                    >
                      <option value="">Select a VRBO booking…</option>
                      {candidates.map((c) => {
                        const startDiff = Math.abs(
                          daysBetween(payout.checkIn, c.startDate)
                        );
                        const endDiff = Math.abs(
                          daysBetween(payout.checkOut, c.endDate)
                        );
                        const proximity =
                          startDiff === 0 && endDiff === 0
                            ? 'exact dates'
                            : `±${startDiff + endDiff}d`;
                        return (
                          <option key={c.id} value={String(c.id)}>
                            #{c.id} {c.guestName} · {formatUtcDate(c.startDate)}–
                            {formatUtcDate(c.endDate)} · {proximity}
                            {c.hasLinkedPayout
                              ? ` · already linked (${formatCurrency(c.linkedPayout || 0)})`
                              : ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      disabled={
                        !selected ||
                        matchingId === payout.reservationId ||
                        deletingId === payout.reservationId
                      }
                      onClick={() => handleManualMatch(payout.reservationId, selected)}
                      className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold"
                    >
                      {matchingId === payout.reservationId ? 'Matching…' : 'Match'}
                    </button>
                    <button
                      type="button"
                      disabled={
                        matchingId === payout.reservationId ||
                        deletingId === payout.reservationId
                      }
                      onClick={() => handleDeleteUnmatched(payout.reservationId)}
                      className="px-4 py-2.5 rounded-xl border border-red-200 bg-white hover:bg-red-50 disabled:opacity-50 text-red-700 text-sm font-semibold"
                      title="Remove this payout and skip this reservation ID on future imports"
                    >
                      {deletingId === payout.reservationId ? 'Deleting…' : 'Delete'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Year Selector + YTD Summary Cards.
          Six columns only when this section is wide enough for text-2xl amounts
          (about 72rem). Narrower widths, including macOS Larger Text, wrap to
          2 or 3 columns so values stay inside the cards. */}
      <div className="@container">
        <div className="flex flex-col gap-4 @min-[72rem]:flex-row @min-[72rem]:items-end @min-[72rem]:justify-between">
          <div className="shrink-0">
            <label className="block text-sm font-medium text-slate-700 mb-1">Report Year</label>
            <select
              value={selectedYear}
              onChange={(e) => {
                setSelectedYear(parseInt(e.target.value));
                setSelectedMonth(null);
              }}
              className="border rounded-xl px-4 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              {availableYears.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </div>

          <div className="grid min-w-0 flex-1 grid-cols-2 gap-3 @min-[36rem]:grid-cols-3 @min-[72rem]:grid-cols-6">
            <StatCard label="Bookings" value={String(yearTotals.bookings)} valueClassName="text-slate-900" />
            <StatCard label="Total Nights" value={String(yearTotals.nights)} valueClassName="text-slate-900" />
            <StatCard
              label="Gross Revenue"
              value={formatCurrency(yearTotals.grossRevenue)}
              valueClassName="text-emerald-600"
            />
            <StatCard
              label="Mgmt Fees (22%)"
              value={formatCurrency(yearTotals.managementFees)}
              valueClassName="text-amber-600"
            />
            <StatCard
              label="Owner Proceeds"
              value={formatCurrency(yearTotals.ownerProceeds)}
              valueClassName="text-emerald-700"
            />
            <StatCard
              label="Expenses (to Owner)"
              value={formatCurrency(yearTotals.expenses || 0)}
              valueClassName="text-red-600"
            />
          </div>
        </div>
      </div>

      {/* Monthly Breakdown Table */}
      <div className="bg-white rounded-2xl border overflow-hidden">
        <div className="px-4 py-4 sm:px-6 border-b flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h3 className="font-semibold text-slate-900">Monthly Breakdown — {selectedYear}</h3>
          <div className="text-xs text-slate-500">
            Includes imported VRBO payouts (gross &amp; net to owner)
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full w-max text-sm whitespace-nowrap">
            <thead className="bg-slate-50 text-slate-700">
              <tr>
                <th className="px-6 py-3 text-left font-semibold">Month</th>
                <th className="px-4 py-3 text-center font-semibold">Bookings</th>
                <th className="px-4 py-3 text-center font-semibold">Nights</th>
                <th className="px-4 py-3 text-right font-semibold bg-green-50 text-green-700">Gross Revenue</th>
                <th className="px-4 py-3 text-right font-semibold bg-green-50 text-green-700">VRBO Payout</th>
                <th className="px-4 py-3 text-right font-semibold bg-red-50 text-red-700">Cleaning</th>
                <th className="px-4 py-3 text-right font-semibold bg-red-50 text-red-700">Taxes</th>
                <th className="px-4 py-3 text-right font-semibold bg-red-50 text-red-700">Mgmt Fee</th>
                <th className="px-4 py-3 text-right font-semibold bg-red-50 text-red-700">Expenses</th>
                <th className="px-4 py-3 text-right font-semibold">Owner Proceeds</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredMonths.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-6 py-8 text-center text-slate-500">
                    No data for {selectedYear}.
                  </td>
                </tr>
              )}
              {filteredMonths.map((month) => (
                <tr key={month.yearMonth} className="hover:bg-slate-50">
                  <td 
                    className="px-6 py-4 font-medium text-slate-900 cursor-pointer hover:text-emerald-600"
                    onClick={() => setSelectedMonth(selectedMonth === month.yearMonth ? null : month.yearMonth)}
                  >{month.monthLabel}</td>
                  <td className="px-4 py-4 text-center">{month.bookings}</td>
                  <td className="px-4 py-4 text-center">{month.nights}</td>
                  <td className="px-4 py-4 text-right font-medium text-green-700 bg-green-50">
                    {formatCurrency(month.grossRevenue)}
                  </td>
                  <td className="px-4 py-4 text-right font-semibold text-green-700 bg-green-50">
                    {formatCurrency(month.vrboPayouts || 0)}
                  </td>
                  <td className="px-4 py-4 text-right text-red-700 bg-red-50">
                    {formatCurrency(month.cleaningFees)}
                  </td>
                  <td className="px-4 py-4 text-right text-red-700 bg-red-50">
                    {formatCurrency(month.jamaicaTaxes + month.texasTaxes)}
                  </td>
                  <td className="px-4 py-4 text-right text-red-700 bg-red-50">
                    {formatCurrency(month.managementFees)}
                  </td>
                  <td className="px-4 py-4 text-right text-red-700 bg-red-50">
                    <Link
                      href={`/admin/expenses?month=${month.yearMonth}`}
                      className="!text-inherit hover:underline underline-offset-2"
                      aria-label={`View expenses for ${month.monthLabel}`}
                    >
                      {formatCurrency(month.expenses || 0)}
                    </Link>
                  </td>
                  <td className="px-4 py-4 text-right font-semibold text-emerald-700">
                    {formatCurrency(month.ownerProceeds)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-50 font-semibold border-t">
              <tr>
                <td className="px-6 py-3">Total</td>
                <td className="px-4 py-3 text-center">{yearTotals.bookings}</td>
                <td className="px-4 py-3 text-center">{yearTotals.nights}</td>
                <td className="px-4 py-3 text-right text-green-700 bg-green-50">
                  {formatCurrency(yearTotals.grossRevenue)}
                </td>
                <td className="px-4 py-3 text-right font-semibold text-green-700 bg-green-50">
                  {formatCurrency(yearTotals.vrboPayouts || 0)}
                </td>
                <td className="px-4 py-3 text-right text-red-700 bg-red-50">
                  {formatCurrency(yearTotals.cleaningFees)}
                </td>
                <td className="px-4 py-3 text-right text-red-700 bg-red-50">
                  {formatCurrency(yearTotals.totalTaxes)}
                </td>
                <td className="px-4 py-3 text-right text-red-700 bg-red-50">
                  {formatCurrency(yearTotals.managementFees)}
                </td>
                <td className="px-4 py-3 text-right text-red-700 bg-red-50">
                  {formatCurrency(yearTotals.expenses || 0)}
                </td>
                <td className="px-4 py-3 text-right text-emerald-700">
                  {formatCurrency(yearTotals.ownerProceeds)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {selectedMonth && (
          <div className="border-t p-4 bg-slate-50">
            {(() => {
              const m = filteredMonths.find(mm => mm.yearMonth === selectedMonth);
              if (!m || !m.bookingsList || m.bookingsList.length === 0) {
                return <div className="text-sm text-slate-500">No bookings recorded for this month.</div>;
              }
              return (
                <div className="min-w-0">
                  <h4 className="font-semibold mb-2">Bookings for {m.monthLabel}</h4>
                  <div className="overflow-x-auto">
                  <table className="min-w-full w-max text-sm whitespace-nowrap">
                    <thead>
                      <tr className="text-left border-b">
                        <th className="py-1">Guest</th>
                        <th className="py-1">Dates</th>
                        <th className="py-1">Source</th>
                        <th className="py-1 text-right">Gross</th>
                      </tr>
                    </thead>
                    <tbody>
                      {m.bookingsList.map((b, idx) => (
                        <tr key={idx} className="border-b last:border-0">
                          <td className="py-1">{b.guestName}</td>
                          <td className="py-1 text-xs text-slate-600">
                            {formatStayDateTime(b.startDate, 'check-in')} – {formatStayDateTime(b.endDate, 'check-out')}
                          </td>
                          <td className="py-1">
                            <span className={`px-2 py-0.5 rounded text-xs ${b.source === 'VRBO' ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-600'}`}>
                              {b.source}
                            </span>
                          </td>
                          <td className="py-1 text-right">{formatCurrency(b.gross || 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                  <button 
                    onClick={() => setSelectedMonth(null)} 
                    className="mt-2 text-xs text-slate-500 hover:text-slate-700"
                  >
                    Close
                  </button>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* Notes */}
      <div className="text-xs text-slate-500 space-y-1 px-1">
        <p>• Gross Revenue, Mgmt Fee and Owner Proceeds include direct quote snapshots + 22%/78% split applied to VRBO gross from imported payouts.</p>
        <p>• Owner Expenses are deducted from Owner Proceeds (entered via /admin/expenses).</p>
        <p>• VRBO Gross / Payout come from imported owner statement CSVs (use the upload box above).</p>
        <p>• Lodging taxes shown are amounts collected (remittance responsibility varies by source).</p>
      </div>
    </div>
  );
}
