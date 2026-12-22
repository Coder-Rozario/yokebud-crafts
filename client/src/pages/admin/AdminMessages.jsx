import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { toast, ToastContainer } from 'react-toastify';
import { FiSearch, FiMail, FiMessageSquare, FiClock, FiSend, FiArrowLeft, FiCheckCircle, FiUser, FiX, FiPackage } from 'react-icons/fi';
import 'react-toastify/dist/ReactToastify.css';
import { apiFetch } from '../../utils/api';
import { ListRowSkeleton } from '../../components/Skeleton';
import io from 'socket.io-client';

// Socket.IO client (used to deliver the composed message to the customer's inquiry)
const BACKEND_URL = (typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname))
  ? 'https://api.yokebud.fi'
  : (import.meta.env.VITE_BACKEND_URL || 'https://api.yokebud.fi');

const socket = io(BACKEND_URL, {
  transports: ['websocket'],
  withCredentials: true,
  reconnection: true,
  reconnectionAttempts: 5,
  reconnectionDelay: 1000,
  timeout: 10000,
});

// product_data is already parsed by the API, but fall back to parsing strings defensively
const parseProductData = (inquiry) => {
  const pd = inquiry?.product_data;
  if (!pd) return {};
  if (typeof pd === 'string') {
    try { return JSON.parse(pd); } catch { return {}; }
  }
  return pd;
};

const getLastMessage = (inquiry) => {
  const msgs = inquiry?.messages;
  return Array.isArray(msgs) && msgs.length ? msgs[msgs.length - 1] : null;
};

const AdminMessages = () => {
  const location = useLocation();

  const [messages, setMessages] = useState([]);
  const [selectedMessage, setSelectedMessage] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  const [showMessageList, setShowMessageList] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [, setUnreadCount] = useState(0);
  const [isSendingReply, setIsSendingReply] = useState(false);

  // Inquiry conversations (chat) shown as cards alongside contact messages
  const [inquiries, setInquiries] = useState([]);
  const [selectedInquiry, setSelectedInquiry] = useState(null);
  const [inquiryReplyText, setInquiryReplyText] = useState('');
  const [isSendingInquiryReply, setIsSendingInquiryReply] = useState(false);
  const inquiryEndRef = useRef(null);

  // Compose popup (opened when redirected from an order's "Open Chat")
  const [composeTarget, setComposeTarget] = useState(null);
  const [composeText, setComposeText] = useState('');
  const [isSendingCompose, setIsSendingCompose] = useState(false);
  const openedRedirectRef = useRef(null);

  useEffect(() => {
    const inquiryId = location.state?.selectInquiryId;
    if (!inquiryId || openedRedirectRef.current === inquiryId) return;
    openedRedirectRef.current = inquiryId;
    setComposeTarget({
      inquiryId,
      customerName: location.state?.customerName || 'Customer',
    });
    setComposeText('');
  }, [location.state?.selectInquiryId, location.state?.customerName]);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const fetchMessages = async () => {
      try {
        const response = await apiFetch('/api/messages', { credentials: 'include' });
        if (!response.ok) throw new Error('Failed to fetch messages');
        const data = await response.json();
        setMessages(data);
        const unread = data.filter(msg => !msg.is_read).length;
        setUnreadCount(unread);
      } catch (error) {
        console.error('Error fetching messages:', error);
        toast.error('Failed to load messages');
      } finally {
        setIsLoading(false);
      }
    };

    fetchMessages();
    const interval = setInterval(fetchMessages, 30000); 
    return () => clearInterval(interval);
  }, []);

  const refreshInquiries = useCallback(async () => {
    try {
      const response = await apiFetch('/api/inquiries', { credentials: 'include' });
      if (!response.ok) throw new Error('Failed to fetch conversations');
      const data = await response.json();
      const list = Array.isArray(data) ? data : (data.inquiries || []);
      setInquiries(list);
      return list;
    } catch (error) {
      console.error('Error fetching conversations:', error);
      return null;
    }
  }, []);

  useEffect(() => {
    refreshInquiries();
    const interval = setInterval(refreshInquiries, 30000);
    return () => clearInterval(interval);
  }, [refreshInquiries]);

  // Live-update conversations when a message is sent/received
  useEffect(() => {
    const handleNewMessage = (payload) => {
      if (!payload?.inquiryId) return;
      setInquiries((prev) => prev.map((inq) => (
        inq.id === payload.inquiryId
          ? { ...inq, messages: [...(inq.messages || []), payload], last_activity: payload.timestamp || new Date().toISOString() }
          : inq
      )));
      setSelectedInquiry((prev) => (
        prev && prev.id === payload.inquiryId
          ? { ...prev, messages: [...(prev.messages || []), payload] }
          : prev
      ));
    };
    socket.on('new_message', handleNewMessage);
    return () => socket.off('new_message', handleNewMessage);
  }, []);

  useEffect(() => {
    if (inquiryEndRef.current) {
      inquiryEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [selectedInquiry]);

  useEffect(() => {
    if (isMobile && selectedMessage) {
      setShowMessageList(false);
    } else {
      setShowMessageList(true);
    }
  }, [isMobile, selectedMessage]);

  const handleSelectMessage = async (message) => {
    setSelectedInquiry(null);
    if (!message.is_read) {
      try {
        const response = await apiFetch(`/api/messages/${message.id}/read`, {
          method: 'PUT',
          credentials: 'include'
        });
        if (response.ok) {
          setMessages(prev => prev.map(msg =>
            msg.id === message.id ? { ...msg, is_read: 1 } : msg
          ));
          setUnreadCount(prev => prev - 1);
        }
      } catch (error) {
        console.error('Error marking message as read:', error);
      }
    }
    setSelectedMessage(message);
    if (isMobile) setShowMessageList(false);
  };

  const handleBackToList = () => {
    setShowMessageList(true);
    if(isMobile) { setSelectedMessage(null); setSelectedInquiry(null); }
  };

  const handleSelectInquiry = (inquiry) => {
    setSelectedMessage(null);
    setSelectedInquiry(inquiry);
    socket.emit('join_inquiry', inquiry.id);
    if (isMobile) setShowMessageList(false);

    if (inquiry.admin_unread_count > 0) {
      setInquiries((prev) => prev.map((inq) => (
        inq.id === inquiry.id ? { ...inq, admin_unread_count: 0 } : inq
      )));
      apiFetch(`/api/inquiries/${inquiry.id}/messages/read`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ userType: 'admin' }),
      }).catch((err) => console.error('Error marking conversation as read:', err));
    }
  };

  const handleInquiryReply = (e) => {
    e.preventDefault();
    const text = inquiryReplyText.trim();
    if (!text || !selectedInquiry) return;

    setIsSendingInquiryReply(true);
    const outgoing = {
      sender_type: 'admin',
      message: text,
      files: [],
      timestamp: new Date().toISOString(),
      is_read: true,
    };
    setSelectedInquiry((prev) => ({ ...prev, messages: [...(prev.messages || []), outgoing] }));
    setInquiries((prev) => prev.map((inq) => (
      inq.id === selectedInquiry.id ? { ...inq, messages: [...(inq.messages || []), outgoing] } : inq
    )));
    socket.emit('send_message', {
      inquiryId: selectedInquiry.id,
      message: text,
      senderType: 'admin',
      files: [],
      temporaryId: `admin-temp-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
    });
    setInquiryReplyText('');
    setIsSendingInquiryReply(false);
  };

  const handleReplySubmit = async (e) => {
    e.preventDefault();
    if (!replyText.trim() || !selectedMessage) return;

    setIsSendingReply(true);

    try {
      const response = await apiFetch('/api/messages/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          messageId: selectedMessage.id,
          email: selectedMessage.email,
          replyText: replyText
        }),
      });

      if (response.ok) {
        toast.success('Reply sent successfully!');
        setReplyText('');
        setMessages(prev => prev.map(msg =>
          msg.id === selectedMessage.id ? { ...msg, is_replied: 1 } : msg
        ));
      } else {
        throw new Error('Failed to send reply');
      }
    } catch (error) {
      console.error('Error sending reply:', error);
      toast.error('Failed to send reply.');
    } finally {
      setIsSendingReply(false);
    }
  };

  const closeCompose = () => {
    setComposeTarget(null);
    setComposeText('');
  };

  const handleComposeSubmit = (e) => {
    e.preventDefault();
    const text = composeText.trim();
    if (!text || !composeTarget?.inquiryId) return;

    const inquiryId = composeTarget.inquiryId;
    setIsSendingCompose(true);
    const temporaryId = `admin-temp-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
    socket.emit('send_message', {
      inquiryId,
      message: text,
      senderType: 'admin',
      files: [],
      temporaryId,
    });
    toast.success(`Message sent to ${composeTarget.customerName}`);
    setIsSendingCompose(false);
    closeCompose();

    // Show the conversation as a card in the inbox and open it
    refreshInquiries().then((list) => {
      const found = list?.find((inq) => inq.id === inquiryId);
      if (found) handleSelectInquiry(found);
    });
  };

  const filteredMessages = messages.filter(message => 
    message.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    message.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
    message.message.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const filteredInquiries = inquiries.filter((inquiry) => {
    const product = parseProductData(inquiry);
    const lastMessage = getLastMessage(inquiry);
    const haystack = [inquiry.customer_name, inquiry.customer_email, product.product_name, lastMessage?.message]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(searchTerm.toLowerCase());
  });

  // Product info (image + name) the customer provided when placing the order
  const selectedInquiryProduct = selectedInquiry ? parseProductData(selectedInquiry) : {};
  const selectedInquiryPhotos = Array.isArray(selectedInquiryProduct.product_photos)
    ? selectedInquiryProduct.product_photos
    : [];
  const selectedInquiryThumb = selectedInquiryPhotos[0] || selectedInquiryProduct.image || null;

  // --- Premium Modern Styles (Fixed Scrolling & Width) ---
  const cssStyles = `
    /* Fix: Use flexbox for full viewport height without overflow */
    .admin-container {
      display: flex;
      height: 100vh;
      width: 100%;
      background-color: #09090b;
      color: #e0e0e0;
      font-family: 'Plus Jakarta Sans', 'Inter', sans-serif;
      overflow: hidden; /* Prevent body scroll */
    }

    /* Fix: Main content flex column to manage header + inbox height */
    .main-content {
      flex: 1;
      height: 100%;
      display: flex;
      flex-direction: column;
      padding: 2rem;
      overflow: hidden;
      position: relative;
    }
    
    @media (max-width: 768px) {
      .main-content { margin-left: 0; padding: 1rem; }
    }
    
    .page-header {
      margin-bottom: 1.5rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-shrink: 0; /* Prevent header from shrinking */
    }

    .page-title {
      font-size: 2rem;
      font-weight: 700;
      letter-spacing: -0.02em;
      background: linear-gradient(135deg, #fff 0%, #a1a1aa 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      margin: 0;
    }
    
    /* Fix: Inbox Layout uses flex:1 to fill remaining space */
    .inbox-layout {
      display: flex;
      gap: 1.5rem;
      flex: 1;           /* Take remaining vertical space */
      min-height: 0;     /* Crucial for nested scrolling to work */
      width: 100%;
    }

    @media (max-width: 768px) {
      .inbox-layout { gap: 0; }
    }

    /* --- List Column --- */
    .message-list-col {
      flex: 1;
      max-width: 400px;
      display: flex;
      flex-direction: column;
      background: rgba(30, 30, 35, 0.4);
      backdrop-filter: blur(19px);
      border: 1px solid rgba(255, 255, 255, 0.05);
      border-radius: 16px;
      padding: 1.5rem;
      height: 100%; /* Fill parent */
      overflow: hidden;
    }

    @media (max-width: 768px) {
       /* On mobile, full width and toggle visibility */
       .message-list-col { 
          max-width: 100%; 
          display: ${!isMobile || showMessageList ? 'flex' : 'none'}; 
          width: 100%;
       }
    }

    .search-wrapper {
        position: relative;
        margin-bottom: 1rem;
        flex-shrink: 0;
    }
    .search-icon {
        position: absolute;
        left: 12px;
        top: 50%;
        transform: translateY(-50%);
        color: #71717a;
    }
    .search-input {
      width: 100%;
      padding: 0.8rem 1rem 0.8rem 2.5rem;
      border-radius: 12px;
      border: 1px solid rgba(255, 255, 255, 0.1);
      background: rgba(0, 0, 0, 0.2);
      color: #e0e0e0;
      font-size: 0.95rem;
      outline: none;
      transition: all 0.3s ease;
    }
    .search-input:focus {
      border-color: rgba(255, 165, 0, 0.5);
      box-shadow: 0 0 0 4px rgba(255, 165, 0, 0.1);
      background: rgba(0, 0, 0, 0.4);
    }

    /* Scrollable List - Independent Scroll */
    .scrollable-list {
        overflow-y: auto;
        padding-right: 5px;
        flex: 1; /* Grow to fill space */
    }
    .scrollable-list::-webkit-scrollbar { width: 6px; }
    .scrollable-list::-webkit-scrollbar-track { background: transparent; }
    .scrollable-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 10px; }
    .scrollable-list::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,0.2); }

    .message-item {
      padding: 1.2rem;
      margin-bottom: 0.8rem;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid transparent;
      cursor: pointer;
      transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
    }
    .message-item:hover {
       background: rgba(255, 255, 255, 0.06);
       transform: translateY(-2px);
    }
    .message-item.active {
       background: rgba(255, 165, 0, 0.08);
       border-color: rgba(255, 165, 0, 0.3);
    }
    .message-item.unread {
       border-left: 3px solid #FFA500;
    }
    
    .msg-header {
        display: flex;
        justify-content: space-between;
        margin-bottom: 0.4rem;
    }
    .msg-name { font-weight: 600; color: #fff; font-size: 0.95rem; }
    .msg-date { font-size: 0.75rem; color: #71717a; }
    .msg-preview {
        font-size: 0.85rem;
        color: #a1a1aa;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .msg-badges { display: flex; gap: 5px; margin-top: 8px; }
    .badge {
        font-size: 0.7rem;
        padding: 2px 8px;
        border-radius: 6px;
        font-weight: 600;
        display: flex;
        align-items: center;
        gap: 4px;
    }
    .badge-new { background: rgba(255, 165, 0, 0.2); color: #FFA500; }
    .badge-replied { background: rgba(52, 211, 153, 0.15); color: #34d399; }

    .list-section-label {
        font-size: 0.72rem;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: #71717a;
        padding: 4px 2px 10px;
        font-weight: 700;
    }
    .inquiry-product {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 6px;
    }
    .inquiry-thumb {
        width: 28px;
        height: 28px;
        border-radius: 8px;
        overflow: hidden;
        background: rgba(255, 165, 0, 0.12);
        color: #FFA500;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }
    .inquiry-thumb img { width: 100%; height: 100%; object-fit: cover; }
    .inquiry-product-name {
        font-size: 0.78rem;
        color: #FFA500;
        font-weight: 600;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .inquiry-thread {
        display: flex;
        flex-direction: column;
        gap: 12px;
    }
    .chat-bubble-row { display: flex; flex-direction: column; max-width: 75%; }
    .chat-bubble-row.user { align-self: flex-start; }
    .chat-bubble-row.admin { align-self: flex-end; align-items: flex-end; }
    .chat-bubble {
        padding: 10px 16px;
        border-radius: 16px;
        font-size: 0.95rem;
        line-height: 1.5;
        white-space: pre-wrap;
        word-break: break-word;
    }
    .chat-bubble-row.user .chat-bubble {
        background: rgba(255, 255, 255, 0.06);
        border: 1px solid rgba(255, 255, 255, 0.08);
        color: #e4e4e7;
    }
    .chat-bubble-row.admin .chat-bubble {
        background: linear-gradient(135deg, #FFA500 0%, #FF8C00 100%);
        color: #000;
    }
    .chat-time { font-size: 0.68rem; color: #71717a; margin-top: 4px; }

    /* --- Details Column --- */
    .message-detail-col {
      flex: 2;
      background: rgba(24, 24, 27, 0.6);
      backdrop-filter: blur(19px);
      border: 1px solid rgba(255, 255, 255, 0.05);
      border-radius: 16px;
      padding: 0;
      display: flex;
      flex-direction: column;
      height: 100%; /* Fill parent */
      overflow: hidden;
    }

    @media (max-width: 768px) {
       .message-detail-col { 
          display: ${isMobile && !showMessageList ? 'flex' : 'none'}; 
          width: 100%;
       }
    }

    .detail-header {
        padding: 1.5rem;
        border-bottom: 1px solid rgba(255,255,255,0.05);
        background: rgba(0,0,0,0.2);
        flex-shrink: 0;
    }
    .detail-top-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.5rem; }
    .detail-name { font-size: 1.4rem; font-weight: 700; color: #fff; display: flex; align-items: center; gap: 10px; }
    .detail-meta { display: flex; gap: 1.5rem; color: #a1a1aa; font-size: 0.9rem; margin-top: 5px; flex-wrap: wrap;}
    .detail-meta span { display: flex; align-items: center; gap: 6px; }

    /* Detail Body - Independent Scroll */
    .detail-body {
        flex: 1; /* Take remaining space */
        padding: 2rem;
        overflow-y: auto; /* Scroll only this part */
        font-size: 1.05rem;
        line-height: 1.7;
        color: #d4d4d8;
        white-space: pre-wrap;
    }
    .detail-body::-webkit-scrollbar { width: 6px; }
    .detail-body::-webkit-scrollbar-track { background: transparent; }
    .detail-body::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 10px; }
    
    .detail-actions {
        padding: 1.5rem;
        border-top: 1px solid rgba(255,255,255,0.05);
        background: rgba(0,0,0,0.2);
        flex-shrink: 0;
    }
    .reply-area {
        position: relative;
    }
    .reply-textarea {
        width: 100%;
        background: rgba(255,255,255,0.03);
        border: 1px solid rgba(255,255,255,0.1);
        border-radius: 12px;
        padding: 1rem;
        color: #fff;
        font-size: 0.95rem;
        min-height: 100px;
        resize: vertical;
        outline: none;
        transition: all 0.3s;
    }
    .reply-textarea:focus {
        border-color: rgba(255, 165, 0, 0.4);
        background: rgba(255,255,255,0.05);
    }
    .send-btn {
        position: absolute;
        bottom: 12px;
        right: 12px;
        background: linear-gradient(135deg, #FFA500 0%, #FF8C00 100%);
        color: #000;
        border: none;
        padding: 0.6rem 1.2rem;
        border-radius: 8px;
        font-weight: 600;
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 8px;
        transition: all 0.2s;
    }
    .send-btn:hover { transform: translateY(-2px); box-shadow: 0 4px 15px rgba(255, 165, 0, 0.3); }
    .send-btn:disabled { opacity: 0.6; cursor: not-allowed; transform: none; }

    .empty-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        height: 100%;
        color: #52525b;
        text-align: center;
    }
    .back-btn {
        background: transparent;
        border: none;
        color: #FFA500;
        display: flex;
        align-items: center;
        gap: 5px;
        font-weight: 600;
        margin-bottom: 1rem;
        cursor: pointer;
    }

    /* --- Compose Popup --- */
    .compose-overlay {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.6);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1.5rem;
      z-index: 1000;
    }
    .compose-modal {
      width: 100%;
      max-width: 480px;
      background: #18181b;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 16px;
      padding: 1.5rem;
      box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
    }
    .compose-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      margin-bottom: 1rem;
    }
    .compose-title { margin: 0; font-size: 1.25rem; font-weight: 700; color: #fff; }
    .compose-sub { margin: 4px 0 0; font-size: 0.85rem; color: #a1a1aa; }
    .compose-close {
      background: transparent;
      border: none;
      color: #71717a;
      cursor: pointer;
      padding: 4px;
      border-radius: 8px;
      display: flex;
      transition: all 0.2s;
    }
    .compose-close:hover { color: #fff; background: rgba(255, 255, 255, 0.06); }
    .compose-textarea {
      width: 100%;
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 12px;
      padding: 1rem;
      color: #fff;
      font-size: 0.95rem;
      min-height: 130px;
      resize: vertical;
      outline: none;
      transition: all 0.3s;
    }
    .compose-textarea:focus {
      border-color: rgba(255, 165, 0, 0.4);
      background: rgba(255, 255, 255, 0.05);
    }
    .compose-actions {
      display: flex;
      justify-content: flex-end;
      gap: 10px;
      margin-top: 1rem;
    }
    .compose-cancel {
      background: transparent;
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: #d4d4d8;
      padding: 0.6rem 1.2rem;
      border-radius: 8px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
    }
    .compose-cancel:hover { background: rgba(255, 255, 255, 0.06); }
    .compose-cancel:disabled, .compose-send:disabled { opacity: 0.6; cursor: not-allowed; }
    .compose-send {
      background: linear-gradient(135deg, #FFA500 0%, #FF8C00 100%);
      color: #000;
      border: none;
      padding: 0.6rem 1.4rem;
      border-radius: 8px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 8px;
      transition: all 0.2s;
    }
    .compose-send:hover { box-shadow: 0 4px 15px rgba(255, 165, 0, 0.3); }
  `;

  return (
    <div className="admin-container">
      <style>{cssStyles}</style>

      <main className="main-content">
        <header className="page-header">
          <h1 className="page-title">Inbox</h1>
        </header>

        <div className="inbox-layout">
            
            {/* --- Left Column: Message List --- */}
            <div className="message-list-col">
                <div className="search-wrapper">
                    <FiSearch className="search-icon" size={18} />
                    <input
                        type="text"
                        placeholder="Search messages..."
                        className="search-input"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>

                <div className="scrollable-list">
                    {isLoading ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '10px 0' }}>
                            {[1, 2, 3, 4, 5].map((i) => <ListRowSkeleton key={i} thumbSize={40} lines={2} />)}
                        </div>
                    ) : (
                        <AnimatePresence>
                            {/* Customer conversations (chat) — shown when a message is sent from an order */}
                            {filteredInquiries.length > 0 && (
                                <div className="list-section-label">Conversations</div>
                            )}
                            {filteredInquiries.map((inquiry) => {
                                const product = parseProductData(inquiry);
                                const lastMessage = getLastMessage(inquiry);
                                const photos = Array.isArray(product.product_photos) ? product.product_photos : [];
                                const thumb = photos[0] || product.image || null;
                                return (
                                    <motion.div
                                        key={`inquiry-${inquiry.id}`}
                                        initial={{ opacity: 0, y: 10 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0 }}
                                        className={`message-item ${selectedInquiry?.id === inquiry.id ? 'active' : ''} ${inquiry.admin_unread_count > 0 ? 'unread' : ''}`}
                                        onClick={() => handleSelectInquiry(inquiry)}
                                    >
                                        <div className="inquiry-product">
                                            <div className="inquiry-thumb">
                                                {thumb ? <img src={thumb} alt={product.product_name || 'Product'} /> : <FiPackage size={14} />}
                                            </div>
                                            <span className="inquiry-product-name">{product.product_name || 'Custom Order'}</span>
                                        </div>
                                        <div className="msg-header">
                                            <span className="msg-name">{inquiry.customer_name || inquiry.customer_email || 'Customer'}</span>
                                            <span className="msg-date">{new Date(inquiry.last_activity || inquiry.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                                        </div>
                                        <div className="msg-preview">
                                            {lastMessage?.message || 'No messages yet'}
                                        </div>
                                        <div className="msg-badges">
                                            {inquiry.admin_unread_count > 0 && (
                                                <span className="badge badge-new"><div style={{width: 6, height: 6, borderRadius: '50%', background: 'currentColor'}}></div> New</span>
                                            )}
                                        </div>
                                    </motion.div>
                                );
                            })}

                            {/* Contact form messages */}
                            {filteredMessages.length > 0 && filteredInquiries.length > 0 && (
                                <div className="list-section-label">Contact Messages</div>
                            )}
                            {filteredMessages.map((message) => (
                                <motion.div
                                    key={message.id}
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0 }}
                                    className={`message-item ${selectedMessage?.id === message.id ? 'active' : ''} ${!message.is_read ? 'unread' : ''}`}
                                    onClick={() => handleSelectMessage(message)}
                                >
                                    <div className="msg-header">
                                        <span className="msg-name">{message.name}</span>
                                        <span className="msg-date">{new Date(message.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                                    </div>
                                    <div className="msg-preview">
                                        {message.message}
                                    </div>
                                    <div className="msg-badges">
                                        {!message.is_read && <span className="badge badge-new"><div style={{width: 6, height: 6, borderRadius: '50%', background: 'currentColor'}}></div> New</span>}
                                        {message.is_replied === 1 && <span className="badge badge-replied"><FiCheckCircle /> Replied</span>}
                                    </div>
                                </motion.div>
                            ))}

                            {filteredMessages.length === 0 && filteredInquiries.length === 0 && (
                                <div style={{textAlign: 'center', padding: '2rem', color: '#52525b'}}>
                                    No messages found
                                </div>
                            )}
                        </AnimatePresence>
                    )}
                </div>
            </div>

            {/* --- Right Column: Message Details --- */}
            <div className="message-detail-col">
                {selectedInquiry ? (
                    <>
                        {isMobile && (
                            <div style={{padding: '1rem', flexShrink: 0}}>
                                <button className="back-btn" onClick={handleBackToList}><FiArrowLeft /> Back</button>
                            </div>
                        )}

                        <div className="detail-header">
                            <div className="detail-top-row">
                                <div className="detail-name">
                                    <div className="inquiry-thumb" style={{width: 40, height: 40}}>
                                        {selectedInquiryThumb ? <img src={selectedInquiryThumb} alt={selectedInquiryProduct.product_name || 'Product'} /> : <FiPackage size={18} />}
                                    </div>
                                    {selectedInquiryProduct.product_name || 'Custom Order'}
                                </div>
                            </div>
                            <div className="detail-meta">
                                <span><FiUser size={14}/> {selectedInquiry.customer_name || selectedInquiry.customer_email || 'Customer'}</span>
                                {selectedInquiry.customer_email && <span><FiMail size={14}/> {selectedInquiry.customer_email}</span>}
                            </div>
                        </div>

                        <div className="detail-body">
                            <div className="inquiry-thread">
                                {(selectedInquiry.messages || []).map((msg, idx) => (
                                    <div key={idx} className={`chat-bubble-row ${msg.sender_type === 'admin' ? 'admin' : 'user'}`}>
                                        <div className="chat-bubble">{msg.message}</div>
                                        {msg.timestamp && (
                                            <div className="chat-time">{new Date(msg.timestamp).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
                                        )}
                                    </div>
                                ))}
                                <div ref={inquiryEndRef} />
                            </div>
                        </div>

                        <div className="detail-actions">
                            <form onSubmit={handleInquiryReply} className="reply-area">
                                <textarea
                                    value={inquiryReplyText}
                                    onChange={(e) => setInquiryReplyText(e.target.value)}
                                    className="reply-textarea"
                                    placeholder="Type your reply..."
                                    disabled={isSendingInquiryReply}
                                />
                                <motion.button
                                    type="submit"
                                    className="send-btn"
                                    whileHover={{ scale: 1.05 }}
                                    whileTap={{ scale: 0.95 }}
                                    disabled={isSendingInquiryReply || !inquiryReplyText.trim()}
                                >
                                    {isSendingInquiryReply ? 'Sending...' : <><FiSend /> Send</>}
                                </motion.button>
                            </form>
                        </div>
                    </>
                ) : selectedMessage ? (
                    <>
                        {isMobile && (
                            <div style={{padding: '1rem', flexShrink: 0}}>
                                <button className="back-btn" onClick={handleBackToList}><FiArrowLeft /> Back</button>
                            </div>
                        )}
                        
                        <div className="detail-header">
                            <div className="detail-top-row">
                                <div className="detail-name">
                                    <FiUser style={{ color: '#FFA500', opacity: 0.8 }} /> {selectedMessage.name}
                                </div>
                                <div style={{display: 'flex', gap: 10}}>
                                    {selectedMessage.is_replied === 1 && <span className="badge badge-replied" style={{fontSize: '0.8rem', padding: '4px 10px'}}><FiCheckCircle /> Replied</span>}
                                </div>
                            </div>
                            <div className="detail-meta">
                                <span><FiMail size={14}/> {selectedMessage.email}</span>
                                <span><FiClock size={14}/> {new Date(selectedMessage.created_at).toLocaleString()}</span>
                                {selectedMessage.whatsapp && <span><FiMessageSquare size={14}/> {selectedMessage.whatsapp}</span>}
                            </div>
                        </div>

                        <div className="detail-body">
                            {selectedMessage.message}
                        </div>

                        <div className="detail-actions">
                            <form onSubmit={handleReplySubmit} className="reply-area">
                                <textarea
                                    value={replyText}
                                    onChange={(e) => setReplyText(e.target.value)}
                                    className="reply-textarea"
                                    placeholder={`Reply to ${selectedMessage.name}...`}
                                    disabled={isSendingReply}
                                />
                                <motion.button
                                    type="submit"
                                    className="send-btn"
                                    whileHover={{ scale: 1.05 }}
                                    whileTap={{ scale: 0.95 }}
                                    disabled={isSendingReply || !replyText.trim()}
                                >
                                    {isSendingReply ? 'Sending...' : <><FiSend /> Send Reply</>}
                                </motion.button>
                            </form>
                        </div>
                    </>
                ) : (
                    <div className="empty-state">
                        <FiMessageSquare size={45} style={{ opacity: 0.2, marginBottom: '1rem' }} />
                        <h3 style={{ margin: 0, fontWeight: 600 }}>No message selected</h3>
                        <p style={{ fontSize: '0.9rem', maxWidth: '233px', margin: '10px auto', opacity: 0.6 }}>Choose a message from the list to view details and reply.</p>
                    </div>
                )}
            </div>

        </div>
      </main>

      <AnimatePresence>
        {composeTarget && (
          <motion.div
            className="compose-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeCompose}
          >
            <motion.div
              className="compose-modal"
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.96 }}
              transition={{ duration: 0.2 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="compose-head">
                <div>
                  <h3 className="compose-title">New Message</h3>
                  <p className="compose-sub">To {composeTarget.customerName}</p>
                </div>
                <button type="button" className="compose-close" onClick={closeCompose} aria-label="Close">
                  <FiX size={20} />
                </button>
              </div>
              <form onSubmit={handleComposeSubmit}>
                <textarea
                  className="compose-textarea"
                  value={composeText}
                  onChange={(e) => setComposeText(e.target.value)}
                  placeholder={`Write a message to ${composeTarget.customerName}...`}
                  autoFocus
                  disabled={isSendingCompose}
                />
                <div className="compose-actions">
                  <button type="button" className="compose-cancel" onClick={closeCompose} disabled={isSendingCompose}>
                    Cancel
                  </button>
                  <motion.button
                    type="submit"
                    className="compose-send"
                    whileHover={{ scale: 1.03 }}
                    whileTap={{ scale: 0.97 }}
                    disabled={isSendingCompose || !composeText.trim()}
                  >
                    {isSendingCompose ? 'Sending...' : <><FiSend /> Send</>}
                  </motion.button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <ToastContainer position="top-right" theme="dark" />
    </div>
  );
};

export default AdminMessages;
