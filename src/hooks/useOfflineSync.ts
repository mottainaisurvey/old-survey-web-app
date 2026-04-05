import { useState, useEffect, useCallback } from 'react';
import {
    saveOfflineSubmission,
    getUnsyncedSubmissions,
    getUnsyncedCount,
    markAsSynced,
    incrementRetryCount,
    deleteSubmission,
    clearOldSyncedSubmissions,
    type OfflineSubmission
} from '../utils/offlineStorage';

export interface UseOfflineSyncReturn {
    isOnline: boolean;
    unsyncedCount: number;
    isSyncing: boolean;
    saveForLater: (data: any, token: string) => Promise<number>;
    syncNow: () => Promise<void>;
    clearOldData: () => Promise<void>;
}

/**
 * Custom hook for managing offline data sync
 */
export const useOfflineSync = (): UseOfflineSyncReturn => {
    const [isOnline, setIsOnline] = useState(navigator.onLine);
    const [unsyncedCount, setUnsyncedCount] = useState(0);
    const [isSyncing, setIsSyncing] = useState(false);
    
    // Update online status
    useEffect(() => {
        const handleOnline = () => {
            console.log('App is online');
            setIsOnline(true);
            // Automatically trigger sync when coming online
            syncNow();
        };
        
        const handleOffline = () => {
            console.log('App is offline');
            setIsOnline(false);
        };
        
        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        
        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, []);
    
    // Update unsynced count
    const updateUnsyncedCount = useCallback(async () => {
        try {
            const count = await getUnsyncedCount();
            setUnsyncedCount(count);
        } catch (error) {
            console.error('Failed to get unsynced count:', error);
        }
    }, []);
    
    // Initial count
    useEffect(() => {
        updateUnsyncedCount();
    }, [updateUnsyncedCount]);
    
    // Listen for sync events from service worker
    useEffect(() => {
        const handleSyncEvent = (event: Event) => {
            const customEvent = event as CustomEvent;
            console.log('Submission synced:', customEvent.detail.submissionId);
            updateUnsyncedCount();
        };
        
        window.addEventListener('submission-synced', handleSyncEvent);
        
        return () => {
            window.removeEventListener('submission-synced', handleSyncEvent);
        };
    }, [updateUnsyncedCount]);
    
    /**
     * Save data for offline sync
     */
    const saveForLater = useCallback(async (data: any, token: string): Promise<number> => {
        try {
            const id = await saveOfflineSubmission(data, token);
            await updateUnsyncedCount();
            
            // Show notification
            showNotification('Saved for later', 'Your submission will be sent when you\'re online');
            
            return id;
        } catch (error) {
            console.error('Failed to save offline submission:', error);
            throw error;
        }
    }, [updateUnsyncedCount]);
    
    /**
     * Sync all unsynced submissions now
     */
    const syncNow = useCallback(async () => {
        if (!isOnline) {
            console.log('Cannot sync: offline');
            return;
        }
        
        if (isSyncing) {
            console.log('Sync already in progress');
            return;
        }
        
        setIsSyncing(true);
        
        try {
            const submissions = await getUnsyncedSubmissions();
            
            if (submissions.length === 0) {
                console.log('No submissions to sync');
                setIsSyncing(false);
                return;
            }
            
            console.log(`Syncing ${submissions.length} submissions...`);
            
            let successCount = 0;
            let failCount = 0;
            
            for (const submission of submissions) {
                try {
                    // Attempt to sync
                    const response = await fetch('/api/forms/submit', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${submission.token}`
                        },
                        body: JSON.stringify(submission.data)
                    });
                    
                    if (response.ok) {
                        // Mark as synced
                        await markAsSynced(submission.id!);
                        successCount++;
                        console.log('Synced submission:', submission.id);
                    } else {
                        // Increment retry count
                        await incrementRetryCount(submission.id!);
                        failCount++;
                        console.error('Failed to sync submission:', submission.id, response.status);
                        
                        // Delete if too many retries
                        if ((submission.retryCount || 0) >= 5) {
                            console.warn('Max retries reached, deleting submission:', submission.id);
                            await deleteSubmission(submission.id!);
                        }
                    }
                } catch (error) {
                    console.error('Error syncing submission:', submission.id, error);
                    await incrementRetryCount(submission.id!);
                    failCount++;
                }
            }
            
            await updateUnsyncedCount();
            
            // Show notification
            if (successCount > 0) {
                showNotification(
                    'Sync complete',
                    `${successCount} submission(s) synced successfully${failCount > 0 ? `, ${failCount} failed` : ''}`
                );
            } else if (failCount > 0) {
                showNotification(
                    'Sync failed',
                    `Failed to sync ${failCount} submission(s). Will retry later.`,
                    'error'
                );
            }
            
        } catch (error) {
            console.error('Sync error:', error);
            showNotification('Sync error', 'Failed to sync submissions', 'error');
        } finally {
            setIsSyncing(false);
        }
    }, [isOnline, isSyncing, updateUnsyncedCount]);
    
    /**
     * Clear old synced data
     */
    const clearOldData = useCallback(async () => {
        try {
            const deletedCount = await clearOldSyncedSubmissions(7);
            console.log(`Cleared ${deletedCount} old submissions`);
        } catch (error) {
            console.error('Failed to clear old data:', error);
        }
    }, []);
    
    // Auto-clear old data on mount
    useEffect(() => {
        clearOldData();
    }, [clearOldData]);
    
    return {
        isOnline,
        unsyncedCount,
        isSyncing,
        saveForLater,
        syncNow,
        clearOldData
    };
};

/**
 * Show browser notification
 */
const showNotification = (title: string, body: string, type: 'success' | 'error' | 'info' = 'success') => {
    // Check if notifications are supported and permitted
    if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, {
            body,
            icon: '/icon-192.png',
            badge: '/icon-192.png',
            tag: 'offline-sync'
        });
    } else {
        // Fallback to console
        console.log(`[${type.toUpperCase()}] ${title}: ${body}`);
    }
};

/**
 * Request notification permission
 */
export const requestNotificationPermission = async (): Promise<boolean> => {
    if ('Notification' in window && Notification.permission === 'default') {
        const permission = await Notification.requestPermission();
        return permission === 'granted';
    }
    return Notification.permission === 'granted';
};
