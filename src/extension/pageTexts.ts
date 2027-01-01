import * as path from 'node:path';
import * as vscode from 'vscode';
import { pageTexts, type PageTexts, type PlaceValues, type Script } from '../core';
import { pdfHeader } from './config';

/** What {date} and {file} stand for: today as the interface language writes it, the file's name. */
export function placeValues(doc: vscode.TextDocument, today = new Date()): PlaceValues {
  let date: string;
  try {
    date = new Intl.DateTimeFormat(vscode.env.language, { dateStyle: 'medium' }).format(today);
  } catch {
    date = today.toISOString().slice(0, 10);
  }
  return { date, file: path.basename(doc.fileName) };
}

/** The header, the footer and the watermark of a script, as printed: its own, or the header of the settings. */
export const printedTexts = (doc: vscode.TextDocument, script: Script): PageTexts => pageTexts(script, placeValues(doc), pdfHeader());
