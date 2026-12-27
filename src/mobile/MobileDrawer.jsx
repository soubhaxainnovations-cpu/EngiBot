import { useState } from 'react';
import {
  Calculator,
  Check,
  Edit3,
  FileCheck,
  GraduationCap,
  LogOut,
  MessageSquare,
  Monitor,
  Moon,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';

export default function MobileDrawer({
  open,
  onClose,
  user,
  activeDiscipline,
  isWorkMode,
  conversations,
  currentConversationId,
  onNewChat,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation,
  onOpenTool,
  onOpenAccount,
  onSwitchDesktop,
  onLogout,
  theme,
  onToggleTheme,
}) {
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editingTitle, setEditingTitle] = useState('');

  if (!open) return null;

  const filtered = conversations.filter((c) => {
    if (!search.trim()) return true;
    return String(c.title || '').toLowerCase().includes(search.trim().toLowerCase());
  });

  const submitRename = async (convId, e) => {
    e?.preventDefault();
    const clean = editingTitle.trim();
    if (clean) {
      await onRenameConversation(convId, clean);
    }
    setEditingId(null);
    setEditingTitle('');
  };

  return (
    <div className="m-drawer-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Chats and navigation">
      <aside className="m-drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="m-drawer-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <img src="/logo.png" alt="EngiBot" style={{ width: 28, height: 28, objectFit: 'contain' }} />
            <strong style={{ fontSize: '1.02rem' }}>EngiBot</strong>
          </div>
          <button type="button" className="m-icon-btn" onClick={onClose} aria-label="Close drawer">
            <X size={18} />
          </button>
        </div>

        <button
          type="button"
          className="m-new-chat-btn"
          onClick={() => {
            onNewChat();
            onClose();
          }}
        >
          <Plus size={18} />
          <span>New Chat</span>
        </button>

        {conversations.length > 3 && (
          <input
            type="search"
            className="m-drawer-search"
            placeholder="Search recent chats..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}

        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--m-subtle)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          Recent Chats ({filtered.length})
        </div>

        <div className="m-drawer-list">
          {filtered.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '24px 10px', color: 'var(--m-subtle)', fontSize: '0.82rem' }}>
              <MessageSquare size={24} style={{ opacity: 0.4, marginBottom: 6 }} />
              <div>No conversations yet</div>
            </div>
          ) : (
            filtered.map((conv) => {
              const active = conv.id === currentConversationId;
              const isEditing = editingId === conv.id;
              return (
                <div
                  key={conv.id}
                  className={`m-conv-row ${active ? 'active' : ''}`}
                  onClick={() => {
                    if (!isEditing) {
                      onSelectConversation(conv);
                      onClose();
                    }
                  }}
                >
                  <MessageSquare size={16} color={active ? 'var(--m-accent)' : 'var(--m-subtle)'} style={{ flexShrink: 0 }} />
                  {isEditing ? (
                    <form
                      onSubmit={(e) => submitRename(conv.id, e)}
                      onClick={(e) => e.stopPropagation()}
                      style={{ display: 'flex', alignItems: 'center', gap: 4, flex: 1 }}
                    >
                      <input
                        type="text"
                        className="m-input"
                        style={{ minHeight: 34, padding: '4px 8px', fontSize: 15 }}
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        autoFocus
                      />
                      <button type="submit" className="m-mini-btn positive" style={{ padding: '0 8px' }} aria-label="Save title">
                        <Check size={14} />
                      </button>
                      <button type="button" className="m-mini-btn" style={{ padding: '0 8px' }} onClick={() => setEditingId(null)} aria-label="Cancel rename">
                        <X size={14} />
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className="m-conv-meta">
                        <span className="m-conv-title">{conv.title || 'Untitled Chat'}</span>
                        <span className="m-conv-sub">{conv.discipline || 'general'}</span>
                      </div>
                      <button
                        type="button"
                        className="m-mini-btn"
                        style={{ padding: '0 8px', height: 30 }}
                        aria-label="Rename chat"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingId(conv.id);
                          setEditingTitle(conv.title || '');
                        }}
                      >
                        <Edit3 size={13} />
                      </button>
                      <button
                        type="button"
                        className="m-mini-btn negative"
                        style={{ padding: '0 8px', height: 30 }}
                        aria-label="Delete chat"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteConversation(conv.id);
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="m-drawer-tools">
          <button type="button" className="m-drawer-tool-btn" onClick={() => { onClose(); onOpenTool('calc'); }}>
            <Calculator size={15} />
            <span>Calculators</span>
          </button>
          {!isWorkMode && (
            <button type="button" className="m-drawer-tool-btn" onClick={() => { onClose(); onOpenTool('exam'); }}>
              <GraduationCap size={15} />
              <span>Exam Prep</span>
            </button>
          )}
          <button type="button" className="m-drawer-tool-btn" onClick={() => { onClose(); onOpenTool('diagram'); }}>
            <Sparkles size={15} />
            <span>AI Diagram</span>
          </button>
          <button type="button" className="m-drawer-tool-btn" onClick={() => { onClose(); onOpenTool('logs'); }}>
            <FileCheck size={15} />
            <span>Audit Logs</span>
          </button>
        </div>

        <div className="m-drawer-user">
          <div className="m-drawer-user-row">
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: '0.88rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {user?.name || user?.username}
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--m-accent)', display: 'flex', alignItems: 'center', gap: 4 }}>
                <ShieldCheck size={12} />
                <span>{activeDiscipline?.shortName} • {isWorkMode ? 'Work Mode' : 'Learn Mode'}</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="m-icon-btn" onClick={onToggleTheme} title="Toggle light/dark theme">
                {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
              </button>
              <button type="button" className="m-icon-btn" onClick={() => { onClose(); onOpenAccount(); }} title="Account & Data">
                <SlidersHorizontal size={16} />
              </button>
              <button type="button" className="m-icon-btn" onClick={onLogout} title="Sign Out">
                <LogOut size={16} color="var(--m-danger)" />
              </button>
            </div>
          </div>

          <button type="button" className="m-secondary-btn" onClick={onSwitchDesktop}>
            <Monitor size={15} />
            <span>Switch to Desktop Website</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
