/**
 * Documents a TRD relates to (the request it came from, its source document…). WE-ADP
 * numbers each kind with its own prefix: SRT-, DR-, FRD-, TRD-. The kind is read from
 * the number itself, never from the field it arrived in, so a DR is never relabelled
 * as an FRD. A number with no known prefix is a "Related document".
 */
export const DOCUMENT_KINDS = ['SRT', 'DR', 'FRD', 'TRD'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number] | 'related';

export interface RelatedDocument {
  kind: DocumentKind;
  /** Exactly as WE-ADP wrote it. */
  id: string;
  title?: string;
}

export const DOCUMENT_LABEL: Record<DocumentKind, string> = {
  SRT: 'SRT', DR: 'DR', FRD: 'FRD', TRD: 'TRD', related: 'Related document',
};

export function documentKind(id: string): DocumentKind {
  const prefix = /^([A-Za-z]{2,4})-/.exec(id.trim())?.[1]?.toUpperCase();
  return (DOCUMENT_KINDS as readonly string[]).includes(prefix ?? '') ? prefix as DocumentKind : 'related';
}

/**
 * A record's related documents. Records cached before documents were kept separately
 * hold one number in `frdId` (it was WE-ADP's request number); its kind is read from
 * its prefix like any other.
 */
export function relatedDocuments(remote: { documents?: RelatedDocument[]; frdId?: string; requestTitle?: string } | null | undefined): RelatedDocument[] {
  if (!remote) return [];
  if (remote.documents?.length) return remote.documents;
  if (!remote.frdId) return [];
  return [{ kind: documentKind(remote.frdId), id: remote.frdId, ...(remote.requestTitle ? { title: remote.requestTitle } : {}) }];
}

/** "DR DR-261113-004", or "Related document X-1". */
export function documentLine(document: RelatedDocument): string {
  return `${DOCUMENT_LABEL[document.kind]}: ${document.id}${document.title ? ` (${document.title})` : ''}`;
}
