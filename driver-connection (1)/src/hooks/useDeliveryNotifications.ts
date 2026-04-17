import { useEffect, useRef } from 'react';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import toast from 'react-hot-toast';

export function useDeliveryNotifications(uid?: string, role?: string) {
  const knownStatuses = useRef<Record<string, string>>({});
  const isInitial = useRef(true);

  useEffect(() => {
    if (!uid || !role) return;

    let q;
    if (role === 'client') {
      // Clients care about their own deliveries
      q = query(collection(db, 'deliveries'), where('clientId', '==', uid));
    } else if (role === 'driver') {
      // Drivers care about pending available tasks
      q = query(collection(db, 'deliveries'), where('status', '==', 'pending'));
    }

    if (!q) return;

    const showNotification = (title: string, body: string) => {
      // In-App Notification
      toast.success(`${title}\n${body}`, { 
        duration: 6000, 
        icon: '🔔',
        style: {
          background: '#1A1A1A',
          color: '#E2E8F0',
          border: '1px solid #333'
        }
      });
      
      // Native OS Push Notification if permitted
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, { body });
      }
    };

    const unsubscribe = onSnapshot(q, (snapshot) => {
      if (isInitial.current) {
        // First load: just document current statuses, don't trigger notifications for existing entries
        snapshot.docs.forEach(doc => {
          knownStatuses.current[doc.id] = doc.data().status;
        });
        isInitial.current = false;
        return;
      }

      snapshot.docChanges().forEach(change => {
        const data = change.doc.data();
        const id = change.doc.id;

        if (change.type === 'added') {
          knownStatuses.current[id] = data.status;
          
          // Driver gets alerted for brand new pending missions
          if (role === 'driver' && data.status === 'pending') {
            showNotification(
              'NOUVELLE MISSION DISPONIBLE', 
              `Origine: ${data.pickup?.address}\nTarif d'intervention: ${data.price}€`
            );
          }
        }

        if (change.type === 'modified') {
          const prevStatus = knownStatuses.current[id];
          
          // Client gets alerted when status changes
          if (role === 'client' && prevStatus !== data.status) {
            if (data.status === 'picked_up') {
              showNotification(
                'COLIS_INTERCEPTÉ', 
                `Votre colis (Flux_${id.slice(-6).toUpperCase()}) a été récupéré avec succès.`
              );
            } else if (data.status === 'delivered') {
              showNotification(
                'MISSION_ACCOMPLIE', 
                `Votre colis (Flux_${id.slice(-6).toUpperCase()}) a été livré à destination.`
              );
            }
          }
          
          knownStatuses.current[id] = data.status;
        }
        
        if (change.type === 'removed') {
          delete knownStatuses.current[id];
        }
      });
    });

    return () => {
      unsubscribe();
      isInitial.current = true;
      knownStatuses.current = {};
    };
  }, [uid, role]);
}
