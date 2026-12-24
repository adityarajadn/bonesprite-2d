import { useEffect, useRef, useState } from 'react';
import { Plug, PlugZap } from 'lucide-react';
import {
  DEFAULT_MCP_WS_URL,
  connectMcp,
  disconnectMcp,
  getMcpState,
  setMcpAutoConnect,
  setMcpUrl,
  subscribeMcpState,
  type McpClientState,
} from '../engine/mcpBridge';

export function McpPopover() {
  const [mcp, setMcp] = useState<McpClientState>(() => getMcpState());
  const [openPos, setOpenPos] = useState<{ left: number; top: number } | null>(null);
  const [urlDraft, setUrlDraft] = useState(mcp.url);
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => subscribeMcpState(setMcp), []);

  useEffect(() => {
    if (!openPos) return;
    const close = () => setOpenPos(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [openPos]);

  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (openPos) {
      setOpenPos(null);
      return;
    }
    const r = btnRef.current!.getBoundingClientRect();
    const popW = 288;
    const popH = 216;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - popW - 8));
    const top = r.top >= popH + 12 ? r.top - popH - 6 : r.bottom + 6;
    setUrlDraft(mcp.url);
    setOpenPos({ left, top });
  };

  const dotColor =
    mcp.status === 'connected'
      ? 'var(--success)'
      : mcp.status === 'connecting'
        ? 'var(--warning)'
        : mcp.status === 'error'
          ? 'var(--error)'
          : 'var(--muted-foreground)';

  const isLive = mcp.status === 'connected';
  const isBusy = mcp.status === 'connecting';

  return (
    <>
      <button
        ref={btnRef}
        id="mcpBtn"
        type="button"
        className="btn"
        style={
          isLive
            ? { borderColor: 'var(--success)', color: 'var(--success)', fontWeight: 600 }
            : undefined
        }
        onClick={toggle}
        title="MCP Bridge"
      >
        <span
          className="mcp-dot"
          style={{ background: dotColor }}
          aria-hidden="true"
        />
        {isLive ? <PlugZap size={13} /> : <Plug size={13} />}
        MCP
      </button>

      {openPos && (
        <div
          id="mcpPopover"
          className="popover-menu mcp-popover"
          style={{ left: openPos.left, top: openPos.top }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="popover-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span>MCP Bridge</span>
            <span className="mono" style={{ color: dotColor, fontWeight: 700 }}>
              {mcp.status.toUpperCase()}
            </span>
          </div>

          <div className="mcp-pop-body">
            <label className="mocap-field">
              <span className="insp-label">WebSocket URL</span>
              <input
                id="mcpUrlInput"
                type="text"
                className="text-input mono"
                placeholder={DEFAULT_MCP_WS_URL}
                value={urlDraft}
                onChange={(e) => {
                  setUrlDraft(e.target.value);
                  setMcpUrl(e.target.value);
                }}
              />
            </label>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <label className="mocap-check">
                <input
                  type="checkbox"
                  checked={mcp.autoConnect}
                  onChange={(e) => setMcpAutoConnect(e.target.checked)}
                />
                <span>Auto-connect</span>
              </label>

              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setUrlDraft(DEFAULT_MCP_WS_URL);
                  setMcpUrl(DEFAULT_MCP_WS_URL);
                }}
              >
                Local Default
              </button>
            </div>

            {(mcp.lastError || mcp.lastCommand) && (
              <div className="mono truncate" style={{ fontSize: 11, color: mcp.lastError ? 'var(--error)' : 'var(--muted-foreground)' }}>
                {mcp.lastError || `Last: ${mcp.lastCommand}`}
              </div>
            )}

            <div style={{ display: 'flex', gap: 6 }}>
              {isLive || isBusy ? (
                <button
                  id="mcpDisconnectBtn"
                  type="button"
                  className="btn"
                  style={{ flex: 1 }}
                  onClick={disconnectMcp}
                >
                  Disconnect
                </button>
              ) : (
                <button
                  id="mcpConnectBtn"
                  type="button"
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                  onClick={() => connectMcp(urlDraft)}
                >
                  Connect
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
