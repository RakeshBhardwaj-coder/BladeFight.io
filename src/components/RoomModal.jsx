import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Link2,
  Loader2,
  MapPin,
  PlusCircle,
  RefreshCw,
  Share2,
  Sparkles,
  Swords,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { ARENA_MAPS } from '../data/gameConfig.js';
import { multiplayerClient } from '../multiplayer/MultiplayerClient.js';
import {
  buildShareLink,
  copyTextToClipboard,
  SHARE_BASE_URL,
  shareOrCopyInviteLink,
} from '../multiplayer/shareLinks.js';
import { getCartoonArenaPreviewUrl } from '../systems/CartoonArt.js';

export default function RoomModal({
  inMatch = false,
  initialTab = 'join',
  selectedMap = 'deep_moss',
  onCreateFriendRoom,
  onJoinFriendCode,
  onJoinOpenRoom,
  onClose,
}) {
  const [tab, setTab] = useState(initialTab || 'join');
  const [mapChoice, setMapChoice] = useState(selectedMap || 'deep_moss');
  const [codeInput, setCodeInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedWhat, setCopiedWhat] = useState('');
  const [manualCopyValue, setManualCopyValue] = useState('');
  const [openRooms, setOpenRooms] = useState([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [liveRoom, setLiveRoom] = useState(() => multiplayerClient.getLiveRoomDetails());

  useEffect(() => {
    if (selectedMap) setMapChoice(selectedMap);
  }, [selectedMap]);

  const refreshLiveAndOpenRooms = async () => {
    setLiveRoom(multiplayerClient.getLiveRoomDetails());
    if (!inMatch) {
      setLoadingRooms(true);
      const list = await multiplayerClient.fetchOpenRooms();
      setOpenRooms(Array.isArray(list) ? list : []);
      setLoadingRooms(false);
    }
  };

  useEffect(() => {
    refreshLiveAndOpenRooms();
    const unsub = multiplayerClient.on('state', () => {
      setLiveRoom(multiplayerClient.getLiveRoomDetails());
    });
    const unsubStatus = multiplayerClient.on('status', (msg) => {
      setStatusText(String(msg || ''));
    });
    const timer = inMatch
      ? setInterval(() => {
          setLiveRoom(multiplayerClient.getLiveRoomDetails());
        }, 800)
      : null;
    return () => {
      unsub?.();
      unsubStatus?.();
      if (timer) clearInterval(timer);
    };
  }, [inMatch]);

  const shareLink = liveRoom
    ? buildShareLink(liveRoom.roomCode || liveRoom.roomId, liveRoom.mapId)
    : SHARE_BASE_URL;

  const copyText = async (text, label) => {
    setErrorMsg('');
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setManualCopyValue('');
      setCopiedWhat(label);
      setTimeout(() => setCopiedWhat(''), 2000);
    } else {
      setManualCopyValue(String(text || ''));
    }
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard?.readText?.();
      if (text) {
        setCodeInput(text.trim());
        if (errorMsg) setErrorMsg('');
      }
    } catch {
      // Browser permission prompt or unsupported
    }
  };

  const handleNativeShare = async () => {
    setErrorMsg('');
    const res = await shareOrCopyInviteLink({
      roomCode: liveRoom?.roomCode || liveRoom?.roomId,
      mapId: liveRoom?.mapId || mapChoice,
    });
    if (res.copied || res.shared) {
      setManualCopyValue('');
      setCopiedWhat('link');
      setTimeout(() => setCopiedWhat(''), 2000);
    } else {
      setManualCopyValue(res.url || shareLink);
    }
  };

  const handleCreate = async () => {
    if (busy) return;
    setBusy(true);
    setErrorMsg('');
    const ok = await onCreateFriendRoom?.(mapChoice);
    setBusy(false);
    if (!ok) {
      setErrorMsg(multiplayerClient.lastError || 'Could not create online room right now. Please try again.');
    }
  };

  const handleJoinCode = async (e) => {
    e?.preventDefault?.();
    if (busy) return;
    const raw = codeInput.trim();
    if (!raw) {
      setErrorMsg('Enter your friend’s room code or invite link.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    const ok = await onJoinFriendCode?.(raw);
    setBusy(false);
    if (!ok) {
      setErrorMsg(multiplayerClient.lastError || 'Room not found or already full.');
    }
  };

  const handleJoinPublic = async (roomId) => {
    if (busy) return;
    setBusy(true);
    setErrorMsg('');
    const ok = await onJoinOpenRoom?.(roomId);
    setBusy(false);
    if (!ok) {
      setErrorMsg(multiplayerClient.lastError || 'Could not join room.');
      refreshLiveAndOpenRooms();
    }
  };

  return (
    <div className="pointer-events-auto fixed inset-0 z-[55] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4 [@media(max-height:520px)]:p-2">
      <div className="cartoon-panel animate-cartoon-pop w-full max-w-md md:max-w-lg max-h-[92dvh] overflow-y-auto custom-scroll rounded-3xl p-4 sm:p-6 [@media(max-height:660px)]:p-4 space-y-4 [@media(max-height:660px)]:space-y-3">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="cartoon-btn-sm w-10 h-10 rounded-2xl bg-gradient-to-b from-[#34D399] to-[#10B981] flex items-center justify-center text-[#072617] shrink-0 shadow-[0_2px_0_#064e3b]">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#FFFDF7] truncate comic-stroke-sm">
                {inMatch && liveRoom ? 'Live Room & Friends' : 'Play with Friends'}
              </h2>
              <p className="text-xs text-slate-300 font-bold truncate">
                {inMatch && liveRoom
                  ? `${liveRoom.humanCount}/${liveRoom.maxPlayers} Friends Connected`
                  : 'Join by code, invite friends, or create a private arena'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="cartoon-btn-sm w-10 h-10 rounded-2xl bg-[#34466E] hover:bg-[#415787] text-[#FFFDF7] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Current Room Invite Section (when inside an active match) */}
        {liveRoom && (
          <div className="cartoon-card space-y-3 rounded-2xl p-4 border-2 border-emerald-500/40 bg-[#0E1B24]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black text-slate-300 uppercase tracking-wide flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#34D399]" />
                Your Room Code
              </span>
              <span className="text-xs text-[#34D399] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-950/60 border border-emerald-500/40">
                ● Live Room
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="cartoon-well flex-1 rounded-2xl px-3.5 py-2.5 font-mono-num text-2xl font-black tracking-[0.25em] text-[#FFD426] text-center select-all bg-[#080D15]">
                {liveRoom.roomCode}
              </div>
              <button
                type="button"
                onClick={() => copyText(liveRoom.roomCode, 'code')}
                className="cartoon-btn-sm h-12 px-4 rounded-2xl bg-[#34466E] hover:bg-[#415787] text-[#FFFDF7] text-xs font-black flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                {copiedWhat === 'code' ? <Check className="w-4 h-4 text-[#34D399]" /> : <Copy className="w-4 h-4" />}
                <span>{copiedWhat === 'code' ? 'Copied' : 'Copy Code'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => copyText(shareLink, 'link')}
                className="cartoon-btn-sm flex-1 h-11 px-4 rounded-2xl bg-gradient-to-b from-[#34D399] to-[#10B981] text-[#082417] text-xs sm:text-sm font-display font-black flex items-center justify-center gap-2 cursor-pointer shadow-[0_2px_0_#064e3b]"
              >
                {copiedWhat === 'link' ? <Check className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
                <span>{copiedWhat === 'link' ? 'Invite Link Copied!' : 'Copy Invite Link'}</span>
              </button>
              <button
                type="button"
                onClick={handleNativeShare}
                aria-label="Share Room"
                className="cartoon-btn-sm h-11 px-3.5 rounded-2xl bg-[#34466E] hover:bg-[#415787] text-[#FFFDF7] flex items-center justify-center cursor-pointer shrink-0"
              >
                <Share2 className="w-4 h-4" />
              </button>
            </div>

            {/* Direct Share URL Preview */}
            <div className="cartoon-well rounded-xl px-3 py-1.5 text-[11px] font-mono-num text-sky-300 truncate select-all">
              {shareLink}
            </div>

            {manualCopyValue && (
              <div className="cartoon-well !border-emerald-400/50 rounded-xl p-2 space-y-1">
                <div className="text-[10px] font-extrabold uppercase tracking-wide text-emerald-300">
                  Press Ctrl+C (or tap &amp; copy) to share:
                </div>
                <input
                  type="text"
                  readOnly
                  value={manualCopyValue}
                  onFocus={(e) => e.currentTarget.select()}
                  onClick={(e) => e.currentTarget.select()}
                  autoFocus
                  className="w-full bg-[#080D15] text-[#FFFDF7] font-mono-num text-xs font-bold px-2.5 py-1.5 rounded-lg border border-emerald-500/40 outline-none select-all"
                />
              </div>
            )}

            {/* Live Members inside this Room */}
            {(liveRoom.members || []).length > 0 && (
              <div className="pt-2.5 border-t border-slate-800/80 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400">
                  <span className="flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-sky-400" />
                    Connected Players
                  </span>
                  <span className="font-mono-num text-slate-300 font-bold">{liveRoom.members.length} Total</span>
                </div>
                <div className="max-h-36 overflow-y-auto custom-scroll space-y-1 pr-0.5">
                  {liveRoom.members.map((m) => (
                    <div
                      key={m.id}
                      className={`flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs ${
                        m.isLocal
                          ? 'bg-amber-500/15 border border-amber-500/30 text-amber-200 font-black'
                          : !m.isBot
                          ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 font-bold'
                          : 'bg-[#141B29] text-slate-400 font-semibold'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        {m.isHost && <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                        <span className="truncate">{m.name}</span>
                        <span className="text-[10px] text-slate-400 font-normal">
                          {m.isLocal ? '· You' : !m.isBot ? '· Friend' : '· Bot'}
                        </span>
                      </span>
                      <span className="font-mono-num text-[11px] text-amber-300 flex items-center gap-1 shrink-0 font-bold">
                        <Swords className="w-3 h-3" />
                        {m.swordCount}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab Switcher when outside active match */}
        {(!inMatch || !liveRoom) && (
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#0B0F17] rounded-2xl border-2 border-[#1E293B]">
            <button
              type="button"
              onClick={() => {
                setTab('join');
                setErrorMsg('');
              }}
              className={`h-10 rounded-xl font-display text-xs sm:text-sm font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
                tab === 'join'
                  ? 'bg-gradient-to-b from-[#38BDF8] to-[#0284C7] text-white shadow-[0_2px_0_#0369a1]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5 shrink-0" />
              <span>Join Friend</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('create');
                setErrorMsg('');
              }}
              className={`h-10 rounded-xl font-display text-xs sm:text-sm font-bold tracking-wide flex items-center justify-center gap-1.5 transition cursor-pointer ${
                tab === 'create'
                  ? 'bg-gradient-to-b from-[#3EE6A5] to-[#059669] text-[#FFFDF7] comic-stroke-sm shadow-[0_2px_0_#064e3b]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <PlusCircle className="w-3.5 h-3.5 shrink-0" />
              <span>Create Room</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('browse');
                setErrorMsg('');
                refreshLiveAndOpenRooms();
              }}
              className={`h-10 rounded-xl font-display text-xs sm:text-sm font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
                tab === 'browse'
                  ? 'bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] text-white shadow-[0_2px_0_#9a3412]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span>Lobbies</span>
            </button>
          </div>
        )}

        {/* TAB 1: JOIN FRIEND */}
        {(!inMatch || !liveRoom) && tab === 'join' && (
          <form onSubmit={handleJoinCode} className="space-y-3.5">
            <div className="space-y-1.5">
              <label htmlFor="friend-room-code" className="block text-xs font-black text-slate-200">
                Enter Friend's Room Code or Invite Link:
              </label>
              <div className="relative">
                <input
                  id="friend-room-code"
                  type="text"
                  value={codeInput}
                  onChange={(e) => {
                    setCodeInput(e.target.value);
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="BLADE7 or rakeshbhardwaj.itch.io/bladefight?room=..."
                  className="cartoon-well w-full h-13 pl-4 pr-24 rounded-2xl focus:border-[#38BDF8] outline-none text-base sm:text-lg font-mono-num font-black text-[#FFD426] placeholder:text-slate-500 placeholder:font-sans placeholder:font-bold placeholder:text-xs tracking-wider text-center"
                />
                <button
                  type="button"
                  onClick={handlePaste}
                  className="absolute right-2 top-2 h-9 px-3 rounded-xl bg-[#283755] hover:bg-[#34466E] text-sky-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Paste</span>
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="cartoon-btn w-full h-12 rounded-2xl bg-gradient-to-b from-[#38BDF8] via-[#0284C7] to-[#0369A1] disabled:opacity-60 text-[#FFFDF7] font-display font-black text-sm sm:text-base flex items-center justify-center gap-2 cursor-pointer comic-stroke-sm shadow-[0_3px_0_#0369a1]"
            >
              {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <UserPlus className="w-5 h-5" />}
              <span>{busy ? statusText || 'Connecting to Room...' : 'Join Friend’s Battle!'}</span>
            </button>

            <div className="bg-[#121927] border border-slate-800 rounded-2xl p-3 text-xs text-slate-300 space-y-1">
              <div className="font-bold text-[#FFD426] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#FFD426]" />
                <span>How to Play with Friends:</span>
              </div>
              <p className="text-slate-400">
                1. Your friend clicks <strong>Create Friend Room</strong> and shares their 6-letter code.
              </p>
              <p className="text-slate-400">
                2. Enter or paste the code above and click <strong>Join Friend’s Battle</strong>.
              </p>
            </div>
          </form>
        )}

        {/* TAB 2: CREATE ROOM */}
        {(!inMatch || !liveRoom) && tab === 'create' && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between text-xs font-black text-slate-200">
              <span className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#FF8A1E]" />
                Select Arena for Your Room:
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {ARENA_MAPS.map((m) => {
                const thumbUrl = getCartoonArenaPreviewUrl(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-label={`Select Arena ${m.id}`}
                    onClick={() => setMapChoice(m.id)}
                    className={`h-14 rounded-2xl border-[2.5px] overflow-hidden transition cursor-pointer relative ${
                      mapChoice === m.id
                        ? 'border-[#FFD426] ring-2 ring-[#FFD426]/50 shadow-[0_3px_0_#0A0E17] scale-[1.02]'
                        : 'border-[#101521] opacity-80 hover:opacity-100'
                    }`}
                    style={{
                      backgroundColor: m.bgPrimary,
                      backgroundImage: thumbUrl ? `url(${thumbUrl})` : undefined,
                      backgroundRepeat: 'repeat',
                      backgroundSize: '84px 84px',
                    }}
                  >
                    <span className="absolute bottom-1 left-2 right-2 text-[10px] font-black text-white drop-shadow truncate text-left">
                      {m.name}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleCreate}
              disabled={busy}
              className="cartoon-btn arcade-room-btn w-full h-12 rounded-2xl disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
            >
              {busy ? (
                <Loader2 className="relative z-10 w-5 h-5 animate-spin text-[#FFFDF7]" />
              ) : (
                <PlusCircle className="relative z-10 w-5 h-5 text-[#D1FAE5] drop-shadow-[0_1.5px_0_#05160E]" />
              )}
              <span className="relative z-10 arcade-room-text text-sm sm:text-base tracking-wide">
                {busy ? statusText || 'Creating Room...' : 'Create Friend Room & Play'}
              </span>
            </button>
          </div>
        )}

        {/* TAB 3: BROWSE OPEN PUBLIC ROOMS */}
        {(!inMatch || !liveRoom) && tab === 'browse' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs font-black text-slate-200">
              <span>Active Public Arenas</span>
              <button
                type="button"
                onClick={refreshLiveAndOpenRooms}
                className="text-[#38BDF8] hover:text-sky-300 flex items-center gap-1 cursor-pointer font-bold"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {openRooms.length === 0 ? (
              <div className="cartoon-well text-xs text-slate-400 font-bold rounded-2xl p-4 text-center space-y-1">
                <p>No active public rooms waiting right now.</p>
                <p className="text-[11px] text-slate-500">Create a Friend Room or click PLAY to start an instant arena!</p>
              </div>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto custom-scroll">
                {openRooms.map((r) => (
                  <div
                    key={r.roomId}
                    className="cartoon-card flex items-center justify-between gap-2 rounded-2xl px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-black text-[#FFFDF7] flex items-center gap-1.5">
                        <span className="font-mono-num text-[#FFD426]">{r.roomCode || r.roomId}</span>
                        <span className="text-slate-500">·</span>
                        <span className="capitalize text-slate-200 truncate">{r.mapId}</span>
                      </div>
                      <div className="text-[11px] text-slate-300 font-mono-num font-bold">
                        {r.clients}/{r.maxClients} Online
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleJoinPublic(r.roomId)}
                      disabled={busy}
                      className="cartoon-btn-sm px-3.5 py-1.5 rounded-xl bg-gradient-to-b from-[#38BDF8] to-[#0284C7] text-[#FFFDF7] text-xs font-display font-black cursor-pointer shrink-0"
                    >
                      Join
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {!liveRoom && (
          <div className="cartoon-card rounded-2xl p-3 space-y-2 border border-sky-500/30 bg-[#0E1726]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5" />
                Share Game Link
              </span>
              {copiedWhat === 'game' && (
                <span className="text-[11px] font-black text-[#34D399] flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" />
                  Copied!
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <div className="cartoon-well flex-1 min-w-0 rounded-xl px-2.5 py-2 text-[11px] font-mono-num text-sky-200 truncate select-all">
                {SHARE_BASE_URL}
              </div>
              <button
                type="button"
                onClick={() => copyText(SHARE_BASE_URL, 'game')}
                className="cartoon-btn-sm h-9 px-3 rounded-xl bg-[#283755] hover:bg-[#34466E] text-[#FFFDF7] text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </button>
              <button
                type="button"
                onClick={handleNativeShare}
                aria-label="Share Game Link"
                className="cartoon-btn-sm h-9 px-3 rounded-xl bg-gradient-to-b from-[#34D399] to-[#10B981] text-[#052014] text-xs font-black flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Share</span>
              </button>
            </div>
          </div>
        )}

        {/* Error notification */}
        {errorMsg && (
          <div className="cartoon-card !bg-[#4A1C28] text-xs font-black text-rose-200 rounded-2xl px-3 py-2.5 text-center border border-rose-500/40">
            {errorMsg}
          </div>
        )}
      </div>
    </div>
  );
}
