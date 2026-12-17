'use client';

import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { CopyButton } from '@/components/copy-button';
import { FormError, Select, TextArea } from '@/components/fields';
import { get, send } from '@/lib/client/api';
import { formatWhen } from '@/lib/format';
import type { WorkRecord } from '@/lib/work/types';
import { SUMMARY_FORMATS, SUMMARY_FORMAT_LABEL, type SummaryFormat } from '@/lib/work/summary';

/**
 * Work notes and the progress summary. The draft is assembled from recorded results
 * and the person's notes only; it is text to edit and copy. Axio never sends it to
 * WE-ADP or to anyone.
 */
export function TrdSummary({ record }: { record: WorkRecord }) {
  const router = useRouter();
  const ids = { notes: useId(), language: useId(), format: useId(), draft: useId() };
  const [format, setFormat] = useState<SummaryFormat>('quick');
  const [notes, setNotes] = useState(record.local.notes);
  const [language, setLanguage] = useState<'ko' | 'en'>(record.local.summary?.language ?? 'ko');
  const [draft, setDraft] = useState(record.local.summary?.text ?? '');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function saveNotes() {
    setError(null);
    const reply = await send('PATCH', `/api/work/trds/${record.key}`, { notes });
    if (reply.ok) { setMessage('Notes saved.'); router.refresh(); } else setError(reply.error);
  }

  async function generate() {
    setError(null);
    if (notes !== record.local.notes) await send('PATCH', `/api/work/trds/${record.key}`, { notes });
    const reply = await get<{ text: string }>(`/api/work/trds/${record.key}/summary?lang=${language}&format=${format}`);
    if (reply.ok) { setDraft(reply.data.text); setMessage('Draft generated from recorded evidence. Edit it before you share it.'); } else setError(reply.error);
  }

  async function saveDraft() {
    setError(null);
    const reply = await send('PATCH', `/api/work/trds/${record.key}`, { summary: { language, text: draft } });
    if (reply.ok) { setMessage('Draft saved.'); router.refresh(); } else setError(reply.error);
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <label htmlFor={ids.notes} className="text-sm font-semibold">Work notes <span className="font-normal text-muted-foreground">· local, used verbatim in the summary</span></label>
        <TextArea id={ids.notes} value={notes} onChange={event => setNotes(event.target.value)} placeholder="엑셀 다운로드 시 2차 인증 검증 로직을 수정했습니다." />
        <div><Button type="button" size="sm" variant="outline" onClick={saveNotes} disabled={notes === record.local.notes}>Save notes</Button></div>
      </div>
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-end gap-2">
          <label htmlFor={ids.language} className="grid gap-1 text-sm font-semibold">Summary language
            <Select id={ids.language} value={language} onChange={event => setLanguage(event.target.value as 'ko' | 'en')} className="w-40">
              <option value="ko">한국어 (Korean)</option>
              <option value="en">English</option>
            </Select>
          </label>
          <label htmlFor={ids.format} className="grid gap-1 text-sm font-semibold">Format
            <Select id={ids.format} value={format} onChange={event => setFormat(event.target.value as SummaryFormat)} className="w-44">
              {SUMMARY_FORMATS.map(option => <option key={option} value={option}>{SUMMARY_FORMAT_LABEL[option]}</option>)}
            </Select>
          </label>
          <Button type="button" size="sm" onClick={generate}>Generate draft</Button>
        </div>
        <label htmlFor={ids.draft} className="sr-only">Summary draft</label>
        <TextArea id={ids.draft} value={draft} onChange={event => setDraft(event.target.value)} className="min-h-56 font-mono text-xs" placeholder="Generate a draft, then edit it." />
        <div className="flex flex-wrap items-center gap-2">
          <CopyButton value={draft} label="Copy summary" />
          <Button type="button" size="sm" variant="outline" onClick={saveDraft} disabled={!draft.trim()}>Save draft</Button>
          {record.local.summary ? <span className="text-xs text-muted-foreground">Saved {formatWhen(record.local.summary.savedAt)}</span> : null}
        </div>
        <p className="text-xs text-muted-foreground">Built only from your notes and recorded results. Axio never sends it: copy it into the company messenger yourself.</p>
        {message ? <p className="text-xs text-muted-foreground" role="status">{message}</p> : null}
        <FormError message={error} />
      </div>
    </div>
  );
}
