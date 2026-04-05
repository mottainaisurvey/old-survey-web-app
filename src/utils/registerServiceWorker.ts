/**
 * Service Worker Registration Utility
 * Handles PWA service worker registration and updates
 */

export interface ServiceWorkerConfig {
    onSuccess?: (registration: ServiceWorkerRegistration) => void;
    onUpdate?: (registration: ServiceWorkerRegistration) => void;
    onOffline?: () => void;
    onOnline?: () => void;
}

/**
 * Register the service worker
 */
export const registerServiceWorker = (config?: ServiceWorkerConfig) => {
    if ('serviceWorker' in navigator) {
        window.addEventListener('load', () => {
            const swUrl = `${import.meta.env.BASE_URL}service-worker.js`;
            
            navigator.serviceWorker
                .register(swUrl)
                .then((registration) => {
                    console.log('Service Worker registered:', registration);
                    
                    // Check for updates
                    registration.onupdatefound = () => {
                        const installingWorker = registration.installing;
                        
                        if (installingWorker) {
                            installingWorker.onstatechange = () => {
                                if (installingWorker.state === 'installed') {
                                    if (navigator.serviceWorker.controller) {
                                        // New update available
                                        console.log('New content available, please refresh');
                                        
                                        if (config?.onUpdate) {
                                            config.onUpdate(registration);
                                        } else {
                                            // Show default update notification
                                            showUpdateNotification(registration);
                                        }
                                    } else {
                                        // Content cached for offline use
                                        console.log('Content cached for offline use');
                                        
                                        if (config?.onSuccess) {
                                            config.onSuccess(registration);
                                        }
                                    }
                                }
                            };
                        }
                    };
                })
                .catch((error) => {
                    console.error('Service Worker registration failed:', error);
                });
        });
        
        // Listen for online/offline events
        window.addEventListener('online', () => {
            console.log('App is online');
            if (config?.onOnline) {
                config.onOnline();
            }
            
            // Trigger background sync
            if ('serviceWorker' in navigator && 'sync' in ServiceWorkerRegistration.prototype) {
                navigator.serviceWorker.ready.then((registration) => {
                    return registration.sync.register('sync-submissions');
                }).catch((error) => {
                    console.error('Background sync registration failed:', error);
                });
            }
        });
        
        window.addEventListener('offline', () => {
            console.log('App is offline');
            if (config?.onOffline) {
                config.onOffline();
            }
        });
        
        // Listen for messages from service worker
        navigator.serviceWorker.addEventListener('message', (event) => {
            console.log('Message from service worker:', event.data);
            
            if (event.data.type === 'SYNC_SUCCESS') {
                // Handle successful sync
                console.log('Submission synced:', event.data.submissionId);
                
                // Dispatch custom event
                window.dispatchEvent(new CustomEvent('submission-synced', {
                    detail: { submissionId: event.data.submissionId }
                }));
            }
        });
    } else {
        console.warn('Service Workers are not supported in this browser');
    }
};

/**
 * Unregister the service worker
 */
export const unregisterServiceWorker = async () => {
    if ('serviceWorker' in navigator) {
        try {
            const registration = await navigator.serviceWorker.ready;
            await registration.unregister();
            console.log('Service Worker unregistered');
        } catch (error) {
            console.error('Service Worker unregistration failed:', error);
        }
    }
};

/**
 * Show update notification to user
 */
const showUpdateNotification = (registration: ServiceWorkerRegistration) => {
    // Create notification element
    const notification = document.createElement('div');
    notification.style.cssText = `
        position: fixed;
        bottom: 20px;
        left: 50%;
        transform: translateX(-50%);
        background: #4f46e5;
        color: white;
        padding: 16px 24px;
        border-radius: 10px;
        box-shadow: 0 10px 40px rgba(0, 0, 0, 0.3);
        z-index: 10000;
        display: flex;
        align-items: center;
        gap: 16px;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    `;
    
    notification.innerHTML = `
        <span>New version available!</span>
        <button id="update-btn" style="
            background: white;
            color: #4f46e5;
            border: none;
            padding: 8px 16px;
            border-radius: 6px;
            font-weight: 600;
            cursor: pointer;
        ">Update</button>
        <button id="dismiss-btn" style="
            background: transparent;
            color: white;
            border: 1px solid white;
            padding: 8px 16px;
            border-radius: 6px;
            cursor: pointer;
        ">Later</button>
    `;
    
    document.body.appendChild(notification);
    
    // Update button handler
    document.getElementById('update-btn')?.addEventListener('click', () => {
        if (registration.waiting) {
            registration.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        window.location.reload();
    });
    
    // Dismiss button handler
    document.getElementById('dismiss-btn')?.addEventListener('click', () => {
        notification.remove();
    });
};

/**
 * Check if the app is running as a PWA
 */
export const isPWA = (): boolean => {
    return window.matchMedia('(display-mode: standalone)').matches ||
           (window.navigator as any).standalone === true;
};

/**
 * Check if the app is online
 */
export const isOnline = (): boolean => {
    return navigator.onLine;
};

/**
 * Prompt user to install PWA
 */
export const promptPWAInstall = () => {
    let deferredPrompt: any = null;
    
    window.addEventListener('beforeinstallprompt', (e) => {
        // Prevent the mini-infobar from appearing
        e.preventDefault();
        
        // Stash the event so it can be triggered later
        deferredPrompt = e;
        
        // Show custom install button/banner
        showInstallPrompt(deferredPrompt);
    });
};

/**
 * Show custom install prompt
 */
const showInstallPrompt = (deferredPrompt: any) => {
    // Create install banner
    const banner = document.createElement('div');
    banner.style.cssText = `
        position: fixed;
        top: 20px;
        left: 50%;
        transform: translateX(-50%);
        background: white;
        padding: 16px 24px;
        border-radius: 10px;
        box-shadow: 0 10px 40px rgba(0, 0, 0, 0.2);
        z-index: 10000;
        display: flex;
        align-items: center;
        gap: 16px;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    `;
    
    banner.innerHTML = `
        <span>📱 Install Mottainai app for offline access</span>
        <button id="install-btn" style="
            background: #4f46e5;
            color: white;
            border: none;
            padding: 8px 16px;
            border-radius: 6px;
            font-weight: 600;
            cursor: pointer;
        ">Install</button>
        <button id="dismiss-install-btn" style="
            background: transparent;
            color: #64748b;
            border: none;
            padding: 8px 16px;
            cursor: pointer;
        ">✕</button>
    `;
    
    document.body.appendChild(banner);
    
    // Install button handler
    document.getElementById('install-btn')?.addEventListener('click', async () => {
        if (deferredPrompt) {
            deferredPrompt.prompt();
            
            const { outcome } = await deferredPrompt.userChoice;
            console.log(`User response to install prompt: ${outcome}`);
            
            deferredPrompt = null;
            banner.remove();
        }
    });
    
    // Dismiss button handler
    document.getElementById('dismiss-install-btn')?.addEventListener('click', () => {
        banner.remove();
    });
};
