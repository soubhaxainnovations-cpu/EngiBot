import React, { useState } from 'react';
import {
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MONO_FONT, getPalette } from '../constants/config';
import { copyOrShareText } from '../utils/share';
import { formatLatexToUnicode, isSafeExternalUrl, repairMojibakeText } from '../utils/formatters';

function renderInlineTokens(lineText, baseColor, palette) {
  const regex = /(\[[^\]]+\]\(https?:\/\/[^)]+\)|`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*|\$[^$\n]+\$|\\\([^)]+\\\))/g;
  const tokens = String(lineText || '').split(regex).filter((t) => t !== '');

  return tokens.map((tok, i) => {
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length >= 2) {
      return (
        <Text
          key={i}
          style={[
            styles.inlineCode,
            {
              color: palette.text,
              backgroundColor: palette.surfaceAlt,
              borderColor: palette.border,
            },
          ]}
        >
          {` ${tok.slice(1, -1)} `}
        </Text>
      );
    }

    if (tok.startsWith('**') && tok.endsWith('**') && tok.length >= 4) {
      return (
        <Text key={i} style={{ fontWeight: '700', color: baseColor }}>
          {tok.slice(2, -2)}
        </Text>
      );
    }

    if (tok.startsWith('*') && tok.endsWith('*') && tok.length >= 3) {
      return (
        <Text key={i} style={{ fontStyle: 'italic', color: baseColor }}>
          {tok.slice(1, -1)}
        </Text>
      );
    }

    if ((tok.startsWith('$') && tok.endsWith('$') && tok.length >= 3) || (tok.startsWith('\\(') && tok.endsWith('\\)'))) {
      const inner = tok.startsWith('$') ? tok.slice(1, -1) : tok.slice(2, -2);
      return (
        <Text
          key={i}
          style={{
            fontFamily: MONO_FONT,
            color: palette.accent,
            fontSize: 13.5,
          }}
        >
          {formatLatexToUnicode(inner)}
        </Text>
      );
    }

    const linkMatch = tok.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    if (linkMatch) {
      return (
        <Text
          key={i}
          style={{ color: palette.accent, textDecorationLine: 'underline' }}
          onPress={() => {
            if (isSafeExternalUrl(linkMatch[2])) {
              Linking.openURL(linkMatch[2]).catch(() => {});
            }
          }}
        >
          {linkMatch[1]}
        </Text>
      );
    }

    return tok;
  });
}

function isTableDivider(line) {
  const trimmed = line.trim();
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{0,}:?\s*$/.test(trimmed);
}

function splitTableRow(line) {
  let clean = line.trim();
  if (clean.startsWith('|')) clean = clean.slice(1);
  if (clean.endsWith('|')) clean = clean.slice(0, -1);
  return clean.split('|').map((cell) => cell.trim());
}

function CodeBlock({ lang, codeBody }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      const res = await copyOrShareText(codeBody, `${lang || 'Code'} Snippet`);
      if (res.copied) {
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      // User dismissed share sheet
    }
  };

  return (
    <View style={styles.codeBlock}>
      <View style={styles.codeHeader}>
        <Text style={styles.codeLang}>{(lang || 'CODE').toUpperCase()}</Text>
        <TouchableOpacity style={styles.copyCodeBtn} onPress={handleCopy} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons
            name={copied ? 'checkmark-outline' : (Platform.OS === 'web' ? 'copy-outline' : 'share-outline')}
            size={14}
            color={copied ? '#4ade80' : '#94a3b8'}
          />
          <Text style={[styles.copyCodeLabel, copied && { color: '#4ade80' }]}>
            {copied ? 'Copied' : (Platform.OS === 'web' ? 'Copy' : 'Share')}
          </Text>
        </TouchableOpacity>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator>
        <Text selectable style={styles.codeText}>
          {codeBody}
        </Text>
      </ScrollView>
    </View>
  );
}

function MarkdownTable({ rows, palette, baseColor, textStyle }) {
  if (!rows.length) return null;
  const header = rows[0];
  const bodyRows = rows.slice(1);
  const colWidths = header.map((h, cIdx) => {
    const maxLen = Math.max(
      h.length,
      ...bodyRows.map((r) => (r[cIdx] || '').length),
    );
    return Math.min(Math.max(maxLen * 8 + 26, 95), 220);
  });

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator style={styles.tableScroll}>
      <View style={[styles.tableCard, { borderColor: palette.border }]}>
        <View style={[styles.tableRow, { backgroundColor: palette.accentSoft, borderBottomColor: palette.border }]}>
          {header.map((cell, cIdx) => (
            <View
              key={cIdx}
              style={[
                styles.tableCell,
                { width: colWidths[cIdx], borderRightColor: palette.border },
                cIdx === header.length - 1 && { borderRightWidth: 0 },
              ]}
            >
              <Text selectable style={[textStyle, { fontWeight: '700', fontSize: 13, color: baseColor }]}>
                {renderInlineTokens(cell, baseColor, palette)}
              </Text>
            </View>
          ))}
        </View>
        {bodyRows.map((row, rIdx) => (
          <View
            key={rIdx}
            style={[
              styles.tableRow,
              {
                backgroundColor: rIdx % 2 === 1 ? palette.surfaceAlt : 'transparent',
                borderBottomColor: palette.border,
              },
              rIdx === bodyRows.length - 1 && { borderBottomWidth: 0 },
            ]}
          >
            {header.map((_, cIdx) => (
              <View
                key={cIdx}
                style={[
                  styles.tableCell,
                  { width: colWidths[cIdx], borderRightColor: palette.border },
                  cIdx === header.length - 1 && { borderRightWidth: 0 },
                ]}
              >
                <Text selectable style={[textStyle, { fontSize: 13, lineHeight: 19, color: baseColor }]}>
                  {renderInlineTokens(row[cIdx] || '', baseColor, palette)}
                </Text>
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

export default function FormattedAIMessage({ content, isDark, textStyle }) {
  const palette = getPalette(isDark);
  const baseColor = palette.text;

  const cleaned = repairMojibakeText(content)
    .replace(/\r\n/g, '\n')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trim();

  const blocks = cleaned.split(/(```[\s\S]*?```|\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\])/g);

  return (
    <View style={styles.container}>
      {blocks.map((seg, idx) => {
        if (!seg) return null;

        if (seg.startsWith('```') && seg.endsWith('```') && seg.length >= 6) {
          const inner = seg.slice(3, -3);
          const firstNewline = inner.indexOf('\n');
          const lang = firstNewline !== -1 ? inner.slice(0, firstNewline).trim() : '';
          const codeBody = firstNewline !== -1 ? inner.slice(firstNewline + 1).trimEnd() : inner.trim();
          return <CodeBlock key={idx} lang={lang} codeBody={codeBody} />;
        }

        if (
          (seg.startsWith('$$') && seg.endsWith('$$') && seg.length >= 4) ||
          (seg.startsWith('\\[') && seg.endsWith('\\]') && seg.length >= 4)
        ) {
          const inner = seg.slice(2, -2).trim();
          return (
            <View
              key={idx}
              style={[
                styles.mathBox,
                {
                  backgroundColor: palette.accentSoft,
                  borderLeftColor: palette.accent,
                  borderColor: palette.border,
                },
              ]}
            >
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <Text selectable style={[styles.mathText, { color: baseColor }]}>
                  {formatLatexToUnicode(inner)}
                </Text>
              </ScrollView>
            </View>
          );
        }

        const lines = seg.split('\n');
        const rendered = [];
        let i = 0;

        while (i < lines.length) {
          const rawLine = lines[i];
          const trimmed = rawLine.trim();

          if (!trimmed) {
            rendered.push(<View key={`${idx}-${i}`} style={{ height: 4 }} />);
            i += 1;
            continue;
          }

          // Markdown table detection
          if (trimmed.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
            const tableRows = [splitTableRow(rawLine)];
            i += 2;
            while (i < lines.length && lines[i].trim().includes('|')) {
              tableRows.push(splitTableRow(lines[i]));
              i += 1;
            }
            rendered.push(
              <MarkdownTable
                key={`${idx}-tbl-${i}`}
                rows={tableRows}
                palette={palette}
                baseColor={baseColor}
                textStyle={textStyle}
              />,
            );
            continue;
          }

          if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
            rendered.push(
              <View key={`${idx}-${i}`} style={[styles.hr, { backgroundColor: palette.border }]} />,
            );
            i += 1;
            continue;
          }

          const headingMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
          if (headingMatch) {
            const level = headingMatch[1].length;
            rendered.push(
              <Text
                key={`${idx}-${i}`}
                selectable
                style={[
                  textStyle,
                  {
                    color: isDark ? '#93c5fd' : '#1d4ed8',
                    fontWeight: '700',
                    fontSize: level <= 2 ? 16.5 : 15,
                    lineHeight: 23,
                    marginTop: 6,
                    marginBottom: 2,
                  },
                ]}
              >
                {headingMatch[2].replace(/\*\*/g, '')}
              </Text>,
            );
            i += 1;
            continue;
          }

          const quoteMatch = trimmed.match(/^>\s?(.*)$/);
          if (quoteMatch) {
            rendered.push(
              <View
                key={`${idx}-${i}`}
                style={[
                  styles.blockquote,
                  { borderLeftColor: palette.accent, backgroundColor: palette.surfaceAlt },
                ]}
              >
                <Text selectable style={[textStyle, { color: palette.textSecondary, fontStyle: 'italic' }]}>
                  {renderInlineTokens(quoteMatch[1], baseColor, palette)}
                </Text>
              </View>,
            );
            i += 1;
            continue;
          }

          const bulletMatch = rawLine.match(/^\s*[-*•]\s+(.*)$/);
          if (bulletMatch) {
            rendered.push(
              <View key={`${idx}-${i}`} style={styles.listRow}>
                <Text style={[styles.bulletMarker, { color: palette.accent }]}>•</Text>
                <Text selectable style={[textStyle, styles.listContent, { color: baseColor }]}>
                  {renderInlineTokens(bulletMatch[1], baseColor, palette)}
                </Text>
              </View>,
            );
            i += 1;
            continue;
          }

          const orderedMatch = rawLine.match(/^\s*(\d+\.)\s+(.*)$/);
          if (orderedMatch) {
            rendered.push(
              <View key={`${idx}-${i}`} style={styles.listRow}>
                <Text style={[styles.orderedMarker, { color: palette.accent }]}>{orderedMatch[1]}</Text>
                <Text selectable style={[textStyle, styles.listContent, { color: baseColor }]}>
                  {renderInlineTokens(orderedMatch[2], baseColor, palette)}
                </Text>
              </View>,
            );
            i += 1;
            continue;
          }

          rendered.push(
            <Text key={`${idx}-${i}`} selectable style={[textStyle, { color: baseColor }]}>
              {renderInlineTokens(rawLine, baseColor, palette)}
            </Text>,
          );
          i += 1;
        }

        return rendered;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 5,
    width: '100%',
  },
  inlineCode: {
    fontFamily: MONO_FONT,
    fontSize: 13,
    borderRadius: 4,
  },
  codeBlock: {
    backgroundColor: '#0f172a',
    borderRadius: 12,
    overflow: 'hidden',
    marginVertical: 6,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  codeHeader: {
    backgroundColor: '#1e293b',
    paddingHorizontal: 12,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  codeLang: {
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  copyCodeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  copyCodeLabel: {
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: '600',
  },
  codeText: {
    color: '#e2e8f0',
    fontFamily: MONO_FONT,
    fontSize: 12.5,
    padding: 12,
    lineHeight: 19,
  },
  mathBox: {
    borderRadius: 10,
    borderWidth: 1,
    borderLeftWidth: 3,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginVertical: 6,
  },
  mathText: {
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
  },
  tableScroll: {
    marginVertical: 6,
  },
  tableCard: {
    borderWidth: 1,
    borderRadius: 10,
    overflow: 'hidden',
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
  },
  tableCell: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRightWidth: 1,
    justifyContent: 'center',
  },
  hr: {
    height: 1,
    marginVertical: 8,
    width: '100%',
  },
  blockquote: {
    borderLeftWidth: 3,
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginVertical: 3,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingLeft: 4,
    marginVertical: 1,
  },
  bulletMarker: {
    fontSize: 16,
    lineHeight: 22,
    marginRight: 8,
    fontWeight: '700',
  },
  orderedMarker: {
    fontSize: 14,
    lineHeight: 23,
    marginRight: 8,
    fontWeight: '700',
    minWidth: 20,
  },
  listContent: {
    flex: 1,
  },
});
