// Buyer-facing wording for enquiry statuses.
export const ENQUIRY_STATUS = {
    new: { label: 'Awaiting dealer', tone: 'muted' },
    responded: { label: 'Dealer replied', tone: 'soft' },
    quoted: { label: 'Quotation received', tone: 'accent' },
    closed_won: { label: 'Purchased', tone: 'solid' },
    closed_lost: { label: 'Closed', tone: 'muted' },
    cancelled: { label: 'Withdrawn', tone: 'muted' },
};
export const OPEN_STATUSES = ['new', 'responded', 'quoted'];

export const statusBadgeClass = (status) => `badge badge-${(ENQUIRY_STATUS[status] || ENQUIRY_STATUS.new).tone}`;
export const statusLabel = (status) => (ENQUIRY_STATUS[status] || { label: status }).label;

export const formatDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
