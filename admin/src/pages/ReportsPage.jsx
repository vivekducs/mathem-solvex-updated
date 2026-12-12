import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api from '../api';
import toast from 'react-hot-toast';
import styles from './ReportsPage.module.css'; // A new, dedicated CSS file
import { Edit, CheckCircle, XCircle, Trash2 } from 'lucide-react';

const ReportsPage = () => {
    const [reports, setReports] = useState([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState('Pending'); // 'Pending' or 'Resolved'

    const fetchReports = useCallback(async () => {
        setLoading(true);
        try {
            // Fetch reports based on the active status tab
            const response = await api.get(`/reports?status=${activeTab}`);
            setReports(response.data || []);
        } catch (error) {
            toast.error("Failed to fetch reports.");
            setReports([]);
        } finally {
            setLoading(false);
        }
    }, [activeTab]);

    useEffect(() => {
        fetchReports();
    }, [fetchReports]);

    const handleStatusUpdate = async (id, newStatus) => {
        const confirmAction = window.confirm(`Are you sure you want to mark this report as ${newStatus}?`);
        if (confirmAction) {
            try {
                await api.patch(`/reports/${id}/status`, { status: newStatus });
                toast.success(`Report marked as ${newStatus}.`);
                fetchReports(); // Refresh the list
            } catch (error) {
                toast.error('Failed to update report status.');
            }
        }
    };

    const handleDeleteReport = async (id) => {
        if (!window.confirm('Are you sure you want to permanently delete this report?')) return;
        try {
            await api.delete(`/reports/${id}`);
            toast.success('Report deleted.');
            fetchReports();
        } catch (error) {
            toast.error('Failed to delete report.');
        }
    };

    return (
        <div className={styles.container}>
            <header className={styles.header}>
                <h1>Reported Issues</h1>
            </header>
            
            <div className={styles.card}>
                <div className={styles.tabsContainer}>
                    <button 
                        onClick={() => setActiveTab('Pending')} 
                        className={`${styles.tabButton} ${activeTab === 'Pending' ? styles.activeTab : ''}`}
                    >
                        Pending
                    </button>
                    <button 
                        onClick={() => setActiveTab('Resolved')} 
                        className={`${styles.tabButton} ${activeTab === 'Resolved' ? styles.activeTab : ''}`}
                    >
                        Resolved
                    </button>
                    <button 
                        onClick={() => setActiveTab('Dismissed')} 
                        className={`${styles.tabButton} ${activeTab === 'Dismissed' ? styles.activeTab : ''}`}
                    >
                        Dismissed
                    </button>
                </div>

                <div className={styles.tableWrapper}>
                    <p className={styles.countInfo}>{reports.length} {activeTab.toLowerCase()} reports found.</p>
                    <table className={styles.dataTable}>
                        <thead>
                            <tr>
                                <th>Question Info</th>
                                <th>Issue Description</th>
                                <th>Date Reported</th>
                                <th className={styles.actionsHeader}>Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading ? (
                                <tr><td colSpan="4" className={styles.loader}>Loading...</td></tr>
                            ) : reports.length > 0 ? (
                                reports.map(report => (
                                    <tr key={report._id}>
                                        <td className={styles.questionInfo}>
                                            {report.questionId?._id ? (
                                                <>
                                                    <strong>{report.questionId.exam}</strong> - {report.questionId.subject}
                                                </>
                                            ) : (
                                                <span className={styles.deletedTag}>Question Deleted</span>
                                            )}
                                        </td>
                                        <td>{report.issueDescription}</td>
                                        <td>{new Date(report.createdAt).toLocaleDateString()}</td>
                                        <td className={styles.actionsCell}>
                                            {report.questionId?._id && (
                                                <Link 
                                                    to={`/admin/questions/edit/${report.questionId._id}`} 
                                                    className={`${styles.actionBtn} ${styles.editBtn}`} 
                                                    title="Edit this question"
                                                >
                                                    <Edit size={18} /> Edit Question
                                                </Link>
                                            )}
                                            {report.status === 'Pending' && (
                                                <>
                                                    <button 
                                                        onClick={() => handleStatusUpdate(report._id, 'Resolved')} 
                                                        className={`${styles.actionBtn} ${styles.resolveBtn}`} 
                                                        title="Mark as Resolved"
                                                    >
                                                        <CheckCircle size={18} /> Mark Resolved
                                                    </button>
                                                    <button 
                                                        onClick={() => handleStatusUpdate(report._id, 'Dismissed')} 
                                                        className={`${styles.actionBtn} ${styles.dismissBtn}`} 
                                                        title="Dismiss Report"
                                                    >
                                                        <XCircle size={18} /> Dismiss
                                                    </button>
                                                </>
                                            )}
                                            <button 
                                                onClick={() => handleDeleteReport(report._id)} 
                                                className={`${styles.actionBtn} ${styles.deleteBtn}`} 
                                                title="Delete Report"
                                            >
                                                <Trash2 size={18} /> Delete
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            ) : (
                                <tr><td colSpan="4" className={styles.noResults}>No {activeTab.toLowerCase()} reports found.</td></tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};

export default ReportsPage;