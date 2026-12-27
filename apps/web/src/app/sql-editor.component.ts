import {
  AfterViewInit,
  Component,
  ElementRef,
  Input,
  OnDestroy,
  ViewChild,
  inject,
} from '@angular/core';
import { basicSetup } from 'codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { PostgreSQL, sql } from '@codemirror/lang-sql';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { Compartment } from '@codemirror/state';
import { tags as t } from '@lezer/highlight';
import { EditorView } from '@codemirror/view';
import { I18nService } from './i18n.service';

export type EditorLanguage = 'sql' | 'js' | 'ts';

const highlightStyle = HighlightStyle.define([
  { tag: t.keyword, color: '#7dd3fc', fontWeight: '600' },
  { tag: [t.typeName, t.standard(t.typeName), t.bool, t.null], color: '#c4b5fd' },
  { tag: [t.string, t.special(t.string)], color: '#86efac' },
  { tag: [t.number, t.integer, t.float], color: '#fbbf24' },
  { tag: t.comment, color: '#64748b', fontStyle: 'italic' },
  { tag: t.operator, color: '#f9a8d4' },
  { tag: [t.propertyName, t.variableName], color: '#e2e8f0' },
  { tag: t.punctuation, color: '#94a3b8' },
]);

const editorTheme = EditorView.theme(
  {
    '&': {
      color: '#e2e8f0',
      backgroundColor: '#08111f',
      fontSize: '14px',
    },
    '.cm-content': {
      fontFamily:
        '"JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace',
      padding: '16px 0',
      caretColor: '#38bdf8',
      lineHeight: '1.65',
    },
    '.cm-scroller': { fontFamily: 'inherit', lineHeight: '1.65' },
    '.cm-gutters': {
      backgroundColor: '#08111f',
      color: '#475569',
      border: 'none',
      paddingLeft: '6px',
    },
    '.cm-activeLine': { backgroundColor: 'rgba(56, 189, 248, 0.055)' },
    '.cm-activeLineGutter': { backgroundColor: 'rgba(56, 189, 248, 0.055)', color: '#94a3b8' },
    '&.cm-focused': { outline: 'none' },
    '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': {
      backgroundColor: 'rgba(56, 189, 248, 0.24)',
    },
    '.cm-cursor': { borderLeftColor: '#38bdf8' },
    '.cm-tooltip': {
      backgroundColor: '#0f1b2f',
      border: '1px solid rgba(148, 163, 184, 0.25)',
      color: '#e2e8f0',
    },
    '.cm-tooltip-autocomplete ul li[aria-selected]': {
      backgroundColor: 'rgba(56, 189, 248, 0.2)',
      color: '#f8fafc',
    },
    '.cm-panels': { backgroundColor: '#0b1628', color: '#e2e8f0' },
    '.cm-searchMatch': { backgroundColor: 'rgba(251, 191, 36, 0.28)' },
  },
  { dark: true },
);

@Component({
  selector: 'app-sql-editor',
  standalone: true,
  template: `<div #host class="editor-host" [attr.aria-label]="ariaLabel"></div>`,
})
export class SqlEditorComponent implements AfterViewInit, OnDestroy {
  readonly i18n = inject(I18nService);

  @ViewChild('host', { static: true }) private host!: ElementRef<HTMLDivElement>;

  private view?: EditorView;
  private pendingDoc = '';
  private editorLanguage: EditorLanguage = 'sql';
  private readonly languageCompartment = new Compartment();

  @Input()
  set doc(value: string) {
    this.pendingDoc = value;
    if (!this.view) return;
    if (this.view.state.doc.toString() === value) return;
    this.view.dispatch({
      changes: { from: 0, to: this.view.state.doc.length, insert: value },
    });
  }

  @Input()
  set language(value: EditorLanguage) {
    if (value === this.editorLanguage) return;
    this.editorLanguage = value;
    if (!this.view) return;
    this.view.dispatch({
      effects: this.languageCompartment.reconfigure(this.languageExtension()),
    });
  }

  get languageValue(): EditorLanguage {
    return this.editorLanguage;
  }

  get ariaLabel(): string {
    return this.editorLanguage === 'sql'
      ? this.i18n.t('editor.ariaLabel')
      : this.i18n.t('editor.codeAriaLabel');
  }

  private languageExtension() {
    if (this.editorLanguage === 'sql') return sql({ dialect: PostgreSQL });
    return javascript({ typescript: this.editorLanguage === 'ts' });
  }

  ngAfterViewInit(): void {
    this.view = new EditorView({
      parent: this.host.nativeElement,
      doc: this.pendingDoc,
      extensions: [
        basicSetup,
        this.languageCompartment.of(this.languageExtension()),
        syntaxHighlighting(highlightStyle),
        editorTheme,
      ],
    });
  }

  getValue(): string {
    return this.view?.state.doc.toString() ?? this.pendingDoc;
  }

  setValue(value: string): void {
    this.pendingDoc = value;
    if (!this.view) return;
    this.view.dispatch({
      changes: { from: 0, to: this.view.state.doc.length, insert: value },
    });
    this.view.focus();
  }

  ngOnDestroy(): void {
    this.view?.destroy();
  }
}
