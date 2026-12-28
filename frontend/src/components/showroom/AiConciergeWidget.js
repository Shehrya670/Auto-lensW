import React, { useState } from 'react';
import { FaPaperPlane, FaRobot } from 'react-icons/fa';
import api from '../../api';

const QUICK_QS = [
    'Any dents or repainted panels?',
    'Transfer tax for a non-filer?',
    'What is the verified mileage & grade?',
    'Is price negotiable or open to exchange?',
];

/**
 * Grounded AI Listing Q&A Concierge (Spyne Vini AI / Impel benchmark — FR-COMM-05).
 */
function AiConciergeWidget({ slug }) {
    const [question, setQuestion] = useState('');
    const [language, setLanguage] = useState('en');
    const [history, setHistory] = useState([]);
    const [busy, setBusy] = useState(false);

    const ask = async (text) => {
        const q = String(text || question).trim();
        if (!q || busy) return;
        setBusy(true);
        setQuestion('');
        try {
            const res = await api.post(`/showroom/${slug}/ask`, { question: q, language });
            setHistory((prev) => [...prev, { q, a: res.data.answer, fields: res.data.grounded_fields || [] }]);
        } catch {
            setHistory((prev) => [...prev, { q, a: 'Could not reach the AI concierge right now.', fields: [] }]);
        } finally {
            setBusy(false);
        }
    };

    return (
        <section className="showroom-card" style={{ marginTop: '1rem' }} aria-label="Ask AutoLens AI about this car">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
                <h3 style={{ margin: 0 }}><FaRobot aria-hidden="true" /> Ask AutoLens AI</h3>
                <div className="voiceover-lang-toggle">
                    <button type="button" className={`lang-btn${language === 'en' ? ' active' : ''}`} onClick={() => setLanguage('en')}>EN</button>
                    <button type="button" className={`lang-btn${language === 'ur' ? ' active' : ''}`} onClick={() => setLanguage('ur')}>اردو</button>
                </div>
            </div>

            <div className="hotspot-chip-list" style={{ marginBottom: '0.65rem' }}>
                {QUICK_QS.map((q) => (
                    <button key={q} type="button" className="hotspot-chip" onClick={() => ask(q)} disabled={busy}>
                        {q}
                    </button>
                ))}
            </div>

            {history.length > 0 && (
                <div style={{ display: 'grid', gap: '0.5rem', marginBottom: '0.7rem' }}>
                    {history.map((item, idx) => (
                        <div key={idx} style={{ padding: '0.55rem 0.7rem', borderRadius: '8px', background: 'var(--tint)', fontSize: '0.84rem' }}>
                            <div><strong>Q:</strong> {item.q}</div>
                            <div dir={language === 'ur' ? 'rtl' : 'ltr'} style={{ marginTop: '0.2rem', color: 'var(--forest)' }}>{item.a}</div>
                        </div>
                    ))}
                </div>
            )}

            <form
                onSubmit={(e) => { e.preventDefault(); ask(question); }}
                style={{ display: 'flex', gap: '0.45rem' }}
            >
                <input
                    className="form-input"
                    placeholder="Ask about defects, auction grade, tax, exchange…"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    maxLength={300}
                />
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !question.trim()} aria-label="Send question">
                    <FaPaperPlane aria-hidden="true" />
                </button>
            </form>
        </section>
    );
}

export default AiConciergeWidget;
