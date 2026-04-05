/**
 * Offline Storage Utility
 * Handles IndexedDB operations for offline data persistence
 */

const DB_NAME = 'mottainai-offline';
const DB_VERSION = 1;
const STORE_NAME = 'submissions';

export interface OfflineSubmission {
    id?: number;
    data: any;
    token: string;
    timestamp: number;
    synced: boolean;
    syncedAt?: number;
    retryCount?: number;
}

/**
 * Open or create the IndexedDB database
 */
export const openDB = (): Promise<IDBDatabase> => {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        
        request.onerror = () => {
            console.error('Failed to open IndexedDB:', request.error);
            reject(request.error);
        };
        
        request.onsuccess = () => {
            resolve(request.result);
        };
        
        request.onupgradeneeded = (event: IDBVersionChangeEvent) => {
            const db = (event.target as IDBOpenDBRequest).result;
            
            // Create object store if it doesn't exist
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                const store = db.createObjectStore(STORE_NAME, { 
                    keyPath: 'id', 
                    autoIncrement: true 
                });
                
                // Create indexes for efficient querying
                store.createIndex('timestamp', 'timestamp', { unique: false });
                store.createIndex('synced', 'synced', { unique: false });
                store.createIndex('syncedAt', 'syncedAt', { unique: false });
            }
        };
    });
};

/**
 * Save a form submission for offline sync
 */
export const saveOfflineSubmission = async (data: any, token: string): Promise<number> => {
    try {
        const db = await openDB();
        
        const submission: OfflineSubmission = {
            data,
            token,
            timestamp: Date.now(),
            synced: false,
            retryCount: 0
        };
        
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readwrite');
            const store = transaction.objectStore(STORE_NAME);
            const request = store.add(submission);
            
            request.onsuccess = () => {
                console.log('Saved offline submission:', request.result);
                resolve(request.result as number);
            };
            
            request.onerror = () => {
                console.error('Failed to save offline submission:', request.error);
                reject(request.error);
            };
        });
    } catch (error) {
        console.error('Error saving offline submission:', error);
        throw error;
    }
};

/**
 * Get all unsynced submissions
 */
export const getUnsyncedSubmissions = async (): Promise<OfflineSubmission[]> => {
    try {
        const db = await openDB();
        
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readonly');
            const store = transaction.objectStore(STORE_NAME);
            const index = store.index('synced');
            const request = index.getAll(false);
            
            request.onsuccess = () => {
                resolve(request.result);
            };
            
            request.onerror = () => {
                reject(request.error);
            };
        });
    } catch (error) {
        console.error('Error getting unsynced submissions:', error);
        throw error;
    }
};

/**
 * Get all submissions (synced and unsynced)
 */
export const getAllSubmissions = async (): Promise<OfflineSubmission[]> => {
    try {
        const db = await openDB();
        
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readonly');
            const store = transaction.objectStore(STORE_NAME);
            const request = store.getAll();
            
            request.onsuccess = () => {
                resolve(request.result);
            };
            
            request.onerror = () => {
                reject(request.error);
            };
        });
    } catch (error) {
        console.error('Error getting all submissions:', error);
        throw error;
    }
};

/**
 * Mark a submission as synced
 */
export const markAsSynced = async (id: number): Promise<void> => {
    try {
        const db = await openDB();
        
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readwrite');
            const store = transaction.objectStore(STORE_NAME);
            const getRequest = store.get(id);
            
            getRequest.onsuccess = () => {
                const submission = getRequest.result;
                
                if (submission) {
                    submission.synced = true;
                    submission.syncedAt = Date.now();
                    
                    const updateRequest = store.put(submission);
                    
                    updateRequest.onsuccess = () => {
                        console.log('Marked submission as synced:', id);
                        resolve();
                    };
                    
                    updateRequest.onerror = () => {
                        reject(updateRequest.error);
                    };
                } else {
                    reject(new Error('Submission not found'));
                }
            };
            
            getRequest.onerror = () => {
                reject(getRequest.error);
            };
        });
    } catch (error) {
        console.error('Error marking submission as synced:', error);
        throw error;
    }
};

/**
 * Increment retry count for a submission
 */
export const incrementRetryCount = async (id: number): Promise<void> => {
    try {
        const db = await openDB();
        
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readwrite');
            const store = transaction.objectStore(STORE_NAME);
            const getRequest = store.get(id);
            
            getRequest.onsuccess = () => {
                const submission = getRequest.result;
                
                if (submission) {
                    submission.retryCount = (submission.retryCount || 0) + 1;
                    
                    const updateRequest = store.put(submission);
                    
                    updateRequest.onsuccess = () => {
                        resolve();
                    };
                    
                    updateRequest.onerror = () => {
                        reject(updateRequest.error);
                    };
                } else {
                    reject(new Error('Submission not found'));
                }
            };
            
            getRequest.onerror = () => {
                reject(getRequest.error);
            };
        });
    } catch (error) {
        console.error('Error incrementing retry count:', error);
        throw error;
    }
};

/**
 * Delete a submission
 */
export const deleteSubmission = async (id: number): Promise<void> => {
    try {
        const db = await openDB();
        
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readwrite');
            const store = transaction.objectStore(STORE_NAME);
            const request = store.delete(id);
            
            request.onsuccess = () => {
                console.log('Deleted submission:', id);
                resolve();
            };
            
            request.onerror = () => {
                reject(request.error);
            };
        });
    } catch (error) {
        console.error('Error deleting submission:', error);
        throw error;
    }
};

/**
 * Clear all synced submissions older than specified days
 */
export const clearOldSyncedSubmissions = async (daysOld: number = 7): Promise<number> => {
    try {
        const db = await openDB();
        const cutoffTime = Date.now() - (daysOld * 24 * 60 * 60 * 1000);
        
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readwrite');
            const store = transaction.objectStore(STORE_NAME);
            const index = store.index('synced');
            const request = index.openCursor(IDBKeyRange.only(true));
            
            let deletedCount = 0;
            
            request.onsuccess = (event) => {
                const cursor = (event.target as IDBRequest).result;
                
                if (cursor) {
                    const submission = cursor.value as OfflineSubmission;
                    
                    if (submission.syncedAt && submission.syncedAt < cutoffTime) {
                        cursor.delete();
                        deletedCount++;
                    }
                    
                    cursor.continue();
                } else {
                    console.log(`Cleared ${deletedCount} old synced submissions`);
                    resolve(deletedCount);
                }
            };
            
            request.onerror = () => {
                reject(request.error);
            };
        });
    } catch (error) {
        console.error('Error clearing old submissions:', error);
        throw error;
    }
};

/**
 * Get count of unsynced submissions
 */
export const getUnsyncedCount = async (): Promise<number> => {
    try {
        const db = await openDB();
        
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readonly');
            const store = transaction.objectStore(STORE_NAME);
            const index = store.index('synced');
            const request = index.count(false);
            
            request.onsuccess = () => {
                resolve(request.result);
            };
            
            request.onerror = () => {
                reject(request.error);
            };
        });
    } catch (error) {
        console.error('Error getting unsynced count:', error);
        return 0;
    }
};
