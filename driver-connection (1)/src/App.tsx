import React, { useState, useEffect, ReactNode } from 'react';
import { 
  collection, 
  query, 
  where, 
  orderBy, 
  onSnapshot, 
  addDoc, 
  updateDoc, 
  getDoc,
  doc, 
  serverTimestamp,
  Timestamp,
  limit
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { useAuth } from './AuthProvider';
import { Package, Truck, Clock, MapPin, CheckCircle2, AlertCircle, Navigation, User as UserIcon, Settings, Camera, Lock, ArrowLeft, ShoppingBag } from 'lucide-react';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { motion, AnimatePresence } from 'motion/react';
import toast from 'react-hot-toast';
import TrackingMap from './components/TrackingMap';
import { useDeliveryNotifications } from './hooks/useDeliveryNotifications';
import { GoogleGenAI } from '@google/genai';

interface Delivery {
  id: string;
  clientId: string;
  driverId?: string;
  status: 'pending' | 'accepted' | 'picked_up' | 'delivered' | 'completed' | 'cancelled';
  pickup: { address: string; lat: number; lng: number };
  dropoff: { address: string; lat: number; lng: number };
  price: number;
  urgency: 'low' | 'medium' | 'urgent';
  note?: string;
  pickupCode?: string;
  currentDriverLocation?: { lat: number; lng: number; timestamp: any };
  acceptedAt?: Timestamp;
  pickedUpAt?: Timestamp;
  deliveredAt?: Timestamp;
  completedAt?: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export default function App() {
  const { user, profile, loading, signIn, updateRole, updateProfile, logout } = useAuth();
  const [view, setView] = useState<'request' | 'history' | 'jobs' | 'settings' | 'detail'>('request');
  const [selectedDeliveryId, setSelectedDeliveryId] = useState<string | null>(null);
  const [isUnlocked, setIsUnlocked] = useState(false);

  useDeliveryNotifications(user?.uid, profile?.role);

  // Driver Tracking Logic
  useEffect(() => {
    if (profile?.role !== 'driver' || !user) return;

    let watchId: number;
    let unsubscribe: () => void;

    const startTracking = async () => {
      // Find active delivery for this driver
      const q = query(
        collection(db, 'deliveries'),
        where('driverId', '==', user.uid),
        where('status', 'in', ['accepted', 'picked_up']),
        orderBy('updatedAt', 'desc'),
        limit(1)
      );

      unsubscribe = onSnapshot(q, (snapshot) => {
        const activeDelivery = snapshot.docs[0];
        
        if (activeDelivery && navigator.geolocation) {
          if (watchId) navigator.geolocation.clearWatch(watchId);
          
          watchId = navigator.geolocation.watchPosition(
            async (position) => {
              try {
                await updateDoc(doc(db, 'deliveries', activeDelivery.id), {
                  currentDriverLocation: {
                    lat: position.coords.latitude,
                    lng: position.coords.longitude,
                    timestamp: serverTimestamp()
                  },
                  updatedAt: serverTimestamp()
                });
              } catch (e) {
                console.error("Tracking update failed", e);
              }
            },
            (error) => console.error("Geolocation error", error),
            { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
          );
        } else {
          if (watchId) navigator.geolocation.clearWatch(watchId);
        }
      });
    };

    startTracking();

    return () => {
      if (unsubscribe) unsubscribe();
      if (watchId) navigator.geolocation.clearWatch(watchId);
    };
  }, [profile, user]);

  if (loading) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center">
        <div className="w-12 h-12 border-4 border-brand border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (!user) {
    return <LandingSection onLogin={signIn} />;
  }

  if (!profile) {
    return <RoleSelection onSelect={updateRole} />;
  }

  if (!profile.securityPin) {
    return <PinSetupScreen onComplete={async (pin) => await updateProfile({ securityPin: pin })} />;
  }

  if (!isUnlocked) {
    return <PinUnlockScreen actualPin={profile.securityPin} onUnlock={() => setIsUnlocked(true)} logout={logout} />;
  }

  return (
    <div className="h-screen bg-surface text-ink flex flex-col font-sans overflow-hidden">
      {/* Header */}
      <header className="h-[60px] md:h-[70px] bg-panel border-b border-border px-4 md:px-8 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 md:gap-3">
          <div className="w-2.5 h-2.5 bg-brand rounded-full logo-glow"></div>
          <span className="font-extrabold text-lg md:text-xl tracking-tighter text-brand truncate max-w-[150px] md:max-w-none">DRIVER CONNECTION</span>
        </div>
        
        <div className="flex items-center gap-3 md:gap-6">
          <button 
            onClick={() => setView('settings')}
            className="flex items-center gap-2 md:gap-3 text-right hover:opacity-80 transition-opacity"
          >
            <div className="hidden sm:block">
              <div className="text-sm font-bold leading-none">{profile.displayName || user.email?.split('@')[0]}</div>
              <div className="text-[10px] text-muted font-bold uppercase tracking-wider mt-1">
                {profile.role === 'client' ? 'Client' : 'Livreur Partenaire'}
              </div>
            </div>
            {profile.photoURL ? (
              <img src={profile.photoURL} alt="Profile" className="w-10 h-10 rounded-full border border-border object-cover" referrerPolicy="no-referrer" />
            ) : (
              <div className="w-10 h-10 rounded-full bg-card border border-border flex items-center justify-center text-muted">
                <UserIcon size={20} />
              </div>
            )}
          </button>
          
          <div className="status-badge px-3 py-1 bg-brand/10 border border-brand text-brand text-[10px] font-bold rounded-full uppercase tracking-tighter">
            Système Opérationnel
          </div>
          <button 
            onClick={logout}
            className="text-[10px] font-bold uppercase tracking-widest bg-card border border-border px-3 py-1.5 rounded hover:bg-neutral-800 transition-colors"
          >
            Sortie
          </button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden relative">
        {/* Sidebar Desktop */}
        <nav className="hidden md:flex w-60 bg-panel border-r border-border p-5 flex-col gap-2 shrink-0 overflow-y-auto">
          <div className="section-title text-[10px] text-muted font-black uppercase tracking-widest mb-2 px-4">Menu</div>
          
          {(profile.role === 'client' || profile.role === 'buyer') ? (
            <>
              <TabButton active={view === 'request'} onClick={() => setView('request')} icon={<Package size={16} />} label="Nouvelle Demande" />
              <TabButton active={view === 'history'} onClick={() => setView('history')} icon={<Clock size={16} />} label="Mes Commandes" />
            </>
          ) : (
            <>
              <TabButton active={view === 'jobs'} onClick={() => setView('jobs')} icon={<Package size={16} />} label="Missions Libres" />
              <TabButton active={view === 'history'} onClick={() => setView('history')} icon={<Truck size={16} />} label="Mes Courses" />
            </>
          )}

          <TabButton active={view === 'settings'} onClick={() => setView('settings')} icon={<Settings size={16} />} label="Configuration" />

          <div className="mt-auto pt-4 border-t border-border">
             <div className="nav-item text-muted text-xs px-4 py-2 cursor-not-allowed">Support Technique</div>
          </div>
        </nav>

        {/* Main Content Area */}
        <main className="flex-1 bg-surface relative map-grid overflow-y-auto scrollbar-none pb-20 md:pb-0">
          <div className="max-w-4xl mx-auto p-4 md:p-8 lg:p-12 h-fit">
            <AnimatePresence mode="wait">
              {view === 'request' && (profile.role === 'client' || profile.role === 'buyer') && <DeliveryRequestForm />}
              {view === 'history' && <DeliveryHistory role={profile.role} uid={user.uid} onSelect={(id) => { setSelectedDeliveryId(id); setView('detail'); }} />}
              {view === 'detail' && selectedDeliveryId && <DeliveryDetailView deliveryId={selectedDeliveryId} role={profile.role} onBack={() => setView('history')} />}
              {view === 'jobs' && profile.role === 'driver' && <DriverMarketplace driverUid={user.uid} />}
              {view === 'settings' && <SettingsView />}
            </AnimatePresence>
          </div>

          {/* Decorative Map Elements (Only visible in marketplace/request hint) */}
          <div className="absolute inset-0 pointer-events-none opacity-5">
             <div className="absolute left-[30%] top-0 bottom-0 w-10 bg-card border-x border-border"></div>
             <div className="absolute left-[60%] top-0 bottom-0 w-10 bg-card border-x border-border"></div>
             <div className="absolute top-[30%] left-0 right-0 h-10 bg-card border-y border-border"></div>
             <div className="absolute top-[60%] left-0 right-0 h-10 bg-card border-y border-border"></div>
          </div>
        </main>

        {/* Conditional Right Panel for Dashboard feel */}
        <aside className="w-80 bg-panel border-l border-border p-6 hidden lg:flex flex-col shrink-0 overflow-y-auto">
          <div className="section-title text-[10px] text-muted font-black uppercase tracking-widest mb-6">Urgences Priority</div>
          
          <div className="flex-1 space-y-4">
             <MiniStatCard label="Actifs en zone" value="14" />
             <MiniStatCard label="Distance Moyenne" value="2.4km" />
             
             <div className="p-4 bg-card rounded-xl border border-border border-l-brand border-l-4">
                <div className="flex justify-between items-start mb-2">
                   <span className="text-red-500 font-bold text-xs uppercase">-12 MIN</span>
                   <span className="text-[9px] bg-surface px-1.5 py-0.5 rounded text-muted font-bold">ID: 9821</span>
                </div>
                <div className="text-sm font-bold text-ink mb-1 truncate">24 Rue de Rivoli, 75004</div>
                <div className="text-[10px] text-muted mb-3 font-medium">Pharmacie de l'Hôtel de Ville</div>
                <button className="w-full bg-brand text-black text-[11px] font-black py-2 rounded uppercase tracking-tighter">Assigner Livreur</button>
             </div>
          </div>

          <div className="mt-8 space-y-2">
             <div className="text-[10px] text-muted font-bold uppercase tracking-widest mb-2">Statut du Noeud</div>
             <div className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse shadow-[0_0_8px_rgba(34,197,94,0.5)]"></div>
                <span className="text-[10px] font-bold text-ink">NODE_CONNECTED: 2ms</span>
             </div>
          </div>
        </aside>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-panel border-t border-border flex items-center justify-around z-50 p-2 pb-safe shadow-[0_-4px_20px_rgba(0,0,0,0.5)]" style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0.5rem), 0.5rem)' }}>
        {(profile.role === 'client' || profile.role === 'buyer') ? (
          <>
            <MobileTabButton active={view === 'request'} onClick={() => setView('request')} icon={<Package size={20} />} label="Nouveau" />
            <MobileTabButton active={view === 'history' || view === 'detail'} onClick={() => setView('history')} icon={<Clock size={20} />} label="Commandes" />
          </>
        ) : (
          <>
            <MobileTabButton active={view === 'jobs'} onClick={() => setView('jobs')} icon={<Package size={20} />} label="Missions" />
            <MobileTabButton active={view === 'history' || view === 'detail'} onClick={() => setView('history')} icon={<Truck size={20} />} label="Courses" />
          </>
        )}
        <MobileTabButton active={view === 'settings'} onClick={() => setView('settings')} icon={<Settings size={20} />} label="Config" />
      </nav>
    </div>
  );
}

function MobileTabButton({ active, onClick, icon, label }: { active: boolean, onClick: () => void, icon: any, label: string }) {
  return (
    <button
      onClick={onClick}
      className={`flex flex-col items-center justify-center p-2 min-w-[64px] transition-all ${
        active 
          ? 'text-brand' 
          : 'text-muted hover:text-white'
      }`}
    >
      <div className="mb-1">{icon}</div>
      <span className="text-[9px] uppercase tracking-wider font-bold text-center leading-none truncate w-full max-w-[70px]">{label}</span>
    </button>
  );
}

function MiniStatCard({ label, value }: { label: string, value: string }) {
  return (
    <div className="p-4 bg-card rounded-xl border border-border text-center">
      <div className="text-xl font-extrabold text-ink leading-none">{value}</div>
      <div className="text-[9px] text-muted uppercase tracking-widest font-black mt-2">{label}</div>
    </div>
  );
}

function TabButton({ active, onClick, icon, label }: { active: boolean, onClick: () => void, icon: ReactNode, label: string }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-3 px-4 py-3 rounded-lg text-sm transition-all text-left ${
        active 
          ? 'bg-card text-ink font-bold border-l-2 border-brand' 
          : 'text-muted hover:text-ink hover:bg-neutral-800'
      }`}
    >
      <span className={active ? 'text-brand' : 'text-muted'}>{icon}</span>
      <span className="tracking-tight">{label}</span>
    </button>
  );
}

function LandingSection({ onLogin }: { onLogin: () => void }) {
  return (
    <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-4 sm:p-8 relative overflow-hidden map-grid">
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] bg-brand/5 rounded-full blur-[160px]"></div>
      </div>
      
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="text-center z-10 max-w-2xl"
      >
        <div className="w-3 h-3 bg-brand rounded-full mx-auto mb-12 logo-glow"></div>
        <h1 className="text-5xl sm:text-7xl font-extrabold mb-8 tracking-tighter text-ink leading-[0.9]">
          DRIVER<br />CONNECTION
        </h1>
        <p className="text-muted text-base sm:text-lg mb-12 max-w-sm mx-auto font-medium uppercase tracking-widest leading-relaxed">
          Logistique Urgente<br />Système de Liaison Stable
        </p>
        <button
          onClick={onLogin}
          className="bg-brand text-black font-black px-12 py-5 rounded-sm text-sm uppercase tracking-[0.2em] hover:bg-white transition-all transform hover:scale-105 active:scale-95 shadow-xl shadow-brand/20"
        >
          Initialiser Session
        </button>
      </motion.div>
    </div>
  );
}

function RoleSelection({ onSelect }: { onSelect: (role: 'client' | 'driver' | 'buyer') => void }) {
  const [selectedRole, setSelectedRole] = useState<'client' | 'driver' | 'buyer' | null>(null);
  const [authCode, setAuthCode] = useState('');
  const [isValidating, setIsValidating] = useState(false);

  const handleValidate = (e: React.FormEvent) => {
    e.preventDefault();
    setIsValidating(true);
    
    setTimeout(() => {
      setIsValidating(false);
      if (selectedRole === 'client' && authCode === 'CL-2026') {
        toast.success('Habilitation Expéditeur Validée');
        onSelect('client');
      } else if (selectedRole === 'driver' && authCode === 'DRV-OP99') {
        toast.success('Habilitation Logisticien Validée');
        onSelect('driver');
      } else {
        toast.error('CODE_ERREUR: Habilitation refusée ou introuvable');
        setAuthCode('');
      }
    }, 1500);
  };

  if (selectedRole) {
    return (
      <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-4 sm:p-8 map-grid relative overflow-hidden">
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="bg-panel border border-border p-10 md:p-12 rounded-2xl shadow-2xl relative max-w-md w-full"
        >
          <div className="text-center mb-8">
            <Lock className="w-12 h-12 text-brand mx-auto mb-6" />
            <h2 className="text-xl font-extrabold mb-2 tracking-tighter text-ink">Accès Restreint</h2>
            <p className="text-muted text-[10px] font-bold uppercase tracking-widest">
              Entrez votre clé d'accréditation {selectedRole === 'client' ? 'Expéditeur' : 'Logisticien'}
            </p>
          </div>
          
          <form onSubmit={handleValidate} className="space-y-6">
            <div>
              <input
                type="text"
                value={authCode}
                onChange={(e) => setAuthCode(e.target.value.toUpperCase())}
                className="w-full bg-surface border border-brand/50 rounded-lg px-4 py-4 text-sm font-black text-ink outline-none text-center tracking-[0.2em] uppercase focus:border-brand focus:bg-black/50 transition-all font-mono"
                placeholder={selectedRole === 'client' ? 'EX: CL-2026' : 'EX: DRV-OP99'}
                disabled={isValidating}
                autoFocus
              />
              <p className="text-[9px] text-muted text-center mt-3 font-medium uppercase tracking-widest">
                <span className="text-brand">Astuce Test:</span> Utilisez le code <strong className="text-white">{selectedRole === 'client' ? 'CL-2026' : 'DRV-OP99'}</strong>
              </p>
            </div>

            <div className="flex gap-4">
              <button
                type="button"
                onClick={() => setSelectedRole(null)}
                className="px-6 py-4 bg-neutral-800 text-muted font-black text-[10px] uppercase rounded-sm hover:bg-neutral-700 hover:text-white transition-all border border-transparent"
                disabled={isValidating}
              >
                Retour
              </button>
              <button
                type="submit"
                disabled={!authCode || isValidating}
                className="flex-1 bg-brand text-black font-black px-6 py-4 rounded-sm text-[10px] uppercase tracking-[0.2em] hover:bg-white transition-all disabled:opacity-50 relative flex justify-center items-center"
              >
                {isValidating ? (
                   <span className="flex items-center gap-2">
                     <span className="w-3 h-3 border-2 border-black border-t-transparent rounded-full animate-spin"></span>
                     Cryptage...
                   </span>
                ) : 'Valider'}
              </button>
            </div>
          </form>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-4 sm:p-8 map-grid">
      <div className="text-[10px] text-muted font-black uppercase tracking-[0.5em] mb-12">Identification Utilisateur</div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 w-full max-w-4xl">
        <RoleCard 
          icon={<Package className="w-8 h-8" />}
          title="EXPÉDITEUR"
          description="Créateur de logistique."
          onClick={() => setSelectedRole('client')}
        />
        <RoleCard 
          icon={<ShoppingBag className="w-8 h-8" />}
          title="ACHETEUR"
          description="Acheteur / Client Final"
          onClick={() => {
            toast.success('Accès Client Confirmé');
            onSelect('buyer');
          }}
        />
        <RoleCard 
          icon={<Truck className="w-8 h-8" />}
          title="LOGISTICIEN"
          description="Opérateur zone de transit."
          onClick={() => setSelectedRole('driver')}
        />
      </div>
    </div>
  );
}

function RoleCard({ icon, title, description, onClick }: any) {
  return (
    <motion.button
      whileHover={{ y: -4 }}
      whileTap={{ scale: 0.98 }}
      onClick={onClick}
      className="p-10 rounded-xl border border-border bg-panel flex flex-col items-center text-center transition-all hover:border-brand hover:shadow-2xl hover:shadow-brand/10"
    >
      <div className="mb-8 text-muted">{icon}</div>
      <h3 className="text-xl font-extrabold mb-4 tracking-tighter text-ink">{title}</h3>
      <p className="text-muted text-[10px] font-bold uppercase tracking-widest leading-relaxed">{description}</p>
    </motion.button>
  );
}

function DeliveryRequestForm() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    pickup: '',
    pickupCoords: { lat: 48.8566, lng: 2.3522 },
    dropoff: '',
    dropoffCoords: { lat: 48.8666, lng: 2.3622 },
    urgency: 'medium' as 'low' | 'medium' | 'urgent',
    note: ''
  });

  const handleGetCurrentLocation = () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition((pos) => {
        setForm(prev => ({
          ...prev,
          pickup: "Ma position actuelle",
          pickupCoords: { lat: pos.coords.latitude, lng: pos.coords.longitude },
          dropoffCoords: { lat: pos.coords.latitude + 0.01, lng: pos.coords.longitude + 0.01 }
        }));
        toast.success("GPS: Position verrouillée");
      }, (err) => {
        toast.error("GPS: Échec de localisation");
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setLoading(true);

    try {
      const price = form.urgency === 'urgent' ? 25 : form.urgency === 'medium' ? 15 : 10;
      const path = 'deliveries';
      const pickupCode = Math.floor(1000 + Math.random() * 9000).toString();
      
      await addDoc(collection(db, path), {
        clientId: user.uid,
        status: 'pending',
        pickup: { address: form.pickup || "Lieu de ramassage", ...form.pickupCoords },
        dropoff: { address: form.dropoff || "Lieu de destination", ...form.dropoffCoords },
        price,
        urgency: form.urgency,
        note: form.note,
        pickupCode,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      toast.success('UNIT_ORDERED: Mission initialisée');
      setForm({ 
        pickup: '', 
        pickupCoords: { lat: 48.8566, lng: 2.3522 }, 
        dropoff: '', 
        dropoffCoords: { lat: 48.8666, lng: 2.3622 }, 
        urgency: 'medium', 
        note: '' 
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'deliveries');
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      className="bg-panel border border-border p-6 md:p-12 rounded-2xl shadow-2xl relative"
    >
      <div className="absolute top-6 right-6 md:top-8 md:right-8 w-1.5 h-1.5 bg-brand rounded-full logo-glow"></div>
      
      <h2 className="text-[10px] font-black uppercase tracking-[0.4em] text-muted mb-12">Init_Delivery_Sequence</h2>
      
      <form onSubmit={handleSubmit} className="space-y-10">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
          <div className="relative">
            <InputGroup 
              label="Origine du Flux" 
              placeholder="Coordonnées de départ..." 
              value={form.pickup} 
              onChange={(v: string) => setForm({ ...form, pickup: v })} 
            />
            <button 
              type="button" 
              onClick={handleGetCurrentLocation}
              className="absolute right-3 top-9 text-brand p-2 hover:bg-brand/10 rounded transition-colors"
              title="Utiliser ma position GPS"
            >
              <Navigation size={16} />
            </button>
          </div>
          <InputGroup 
            label="Point de Choc" 
            placeholder="Destination finale..." 
            value={form.dropoff} 
            onChange={(v: string) => setForm({ ...form, dropoff: v })} 
          />
        </div>

        <div>
          <label className="block text-[9px] font-black uppercase tracking-[0.2em] text-muted mb-4">Niveau de Priorité</label>
          <div className="grid grid-cols-3 gap-3">
            {(['low', 'medium', 'urgent'] as const).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => setForm({ ...form, urgency: u })}
                className={`py-3 px-2 sm:py-4 sm:px-4 rounded border text-[9px] sm:text-[10px] font-black uppercase tracking-widest transition-all ${
                  form.urgency === u 
                    ? 'border-brand bg-brand/10 text-brand' 
                    : 'border-border bg-card text-muted hover:border-neutral-700'
                }`}
              >
                {u}
              </button>
            ))}
          </div>
        </div>

        <InputGroup 
          label="Instructions de Transit" 
          placeholder="Détails techniques optionnels..." 
          value={form.note} 
          onChange={(v) => setForm({ ...form, note: v })} 
          textarea
        />

        <div className="pt-10 flex flex-col sm:flex-row items-center justify-between gap-6 border-t border-border">
          <div className="text-left w-full sm:w-auto">
            <span className="text-muted text-[9px] font-black uppercase tracking-[0.2em]">Estimation Crédits</span>
            <div className="text-4xl font-black text-ink tracking-tighter">{form.urgency === 'urgent' ? 25 : form.urgency === 'medium' ? 15 : 10}€</div>
          </div>
          <button
            disabled={loading || !form.pickup || !form.dropoff}
            className="w-full sm:w-auto bg-brand text-black font-black px-12 py-5 rounded-sm text-xs uppercase tracking-[0.2em] hover:bg-white transition-all transform hover:scale-105 disabled:opacity-30 disabled:hover:scale-100"
          >
            {loading ? 'Opération en cours...' : 'Confirmer Mission'}
          </button>
        </div>
      </form>
    </motion.div>
  );
}

function InputGroup({ label, placeholder, value, onChange, textarea }: any) {
  return (
    <div className="w-full">
      <label className="block text-[9px] font-black uppercase tracking-[0.2em] text-muted mb-3">{label}</label>
      {textarea ? (
        <textarea
          placeholder={placeholder}
          className="w-full bg-surface border border-border rounded-lg px-5 py-4 text-sm font-medium focus:border-brand outline-none min-h-[120px] resize-none text-ink placeholder:text-neutral-700 transition-all shadow-inner"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          type="text"
          placeholder={placeholder}
          className="w-full bg-surface border border-border rounded-lg px-5 py-4 text-sm font-medium focus:border-brand outline-none text-ink placeholder:text-neutral-700 transition-all shadow-inner"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}

function DeliveryHistory({ role, uid, onSelect }: { role: 'client' | 'driver' | 'buyer'; uid: string; onSelect: (id: string) => void }) {
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const q = (role === 'client' || role === 'buyer')
      ? query(collection(db, 'deliveries'), where('clientId', '==', uid), orderBy('createdAt', 'desc'))
      : query(collection(db, 'deliveries'), where('driverId', '==', uid), orderBy('createdAt', 'desc'));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const docs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Delivery));
      setDeliveries(docs);
      setLoading(false);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'deliveries'));

    return unsubscribe;
  }, [role, uid]);

  if (loading) return <div className="text-center py-20 text-muted text-[10px] font-black uppercase tracking-widest animate-pulse">Scan en cours...</div>;

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="space-y-6"
    >
      <div className="text-[10px] text-muted font-black uppercase tracking-[0.5em] mb-8 px-4">Log_History</div>
      {deliveries.length === 0 ? (
        <div className="bg-panel border border-border border-dashed rounded-2xl p-20 text-center">
          <AlertCircle className="mx-auto text-neutral-800 mb-6" size={40} />
          <p className="text-muted text-[10px] font-black uppercase tracking-[0.2em]">Zéro donnée de transit détectée.</p>
        </div>
      ) : (
        deliveries.map(d => (
          <div key={d.id} className="group relative">
            <DeliveryCard delivery={d} role={role} />
            <button 
              onClick={() => onSelect(d.id)}
              className="absolute top-4 right-4 bg-surface/80 backdrop-blur border border-border text-[9px] font-black text-ink uppercase tracking-[0.2em] px-3 py-1.5 rounded opacity-0 group-hover:opacity-100 transition-opacity hover:bg-brand hover:text-black z-10"
            >
              Détails
            </button>
          </div>
        ))
      )}
    </motion.div>
  );
}

function DriverMarketplace({ driverUid }: { driverUid: string }) {
  const [jobs, setJobs] = useState<Delivery[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const q = query(
      collection(db, 'deliveries'), 
      where('status', '==', 'pending'),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const docs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Delivery));
      setJobs(docs);
      setLoading(false);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'deliveries'));

    return unsubscribe;
  }, []);

  const handleAccept = async (id: string) => {
    try {
      await updateDoc(doc(db, 'deliveries', id), {
        status: 'accepted',
        driverId: driverUid,
        acceptedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      toast.success('SYNC_COMPLETE: Cible verrouillée');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `deliveries/${id}`);
    }
  };

  if (loading) return <div className="text-center py-20 text-muted font-black uppercase tracking-[0.4em] animate-pulse">Recherche Missions...</div>;

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-6"
    >
      <div className="col-span-full text-[10px] text-muted font-black uppercase tracking-[0.5em] mb-4">Market_Scan: Zone_Active</div>
      {jobs.length === 0 ? (
        <div className="col-span-full bg-panel border border-border border-dashed rounded-2xl p-20 text-center">
          <Truck className="mx-auto text-neutral-800 mb-6" size={40} />
          <p className="text-muted text-[10px] font-black uppercase tracking-[0.2em]">Silence Radio. En attente de signaux.</p>
        </div>
      ) : (
        jobs.map(j => (
          <div key={j.id} className="bg-panel border border-border p-5 md:p-8 rounded-2xl group hover:border-brand transition-all relative overflow-hidden">
            <div className="absolute top-0 left-0 w-1 h-full bg-brand"></div>
            <div className="flex justify-between items-start mb-6 md:mb-8">
              <span className={`px-2 py-1 rounded text-[9px] font-black uppercase tracking-tighter ${
                j.urgency === 'urgent' ? 'bg-red-500/10 text-red-500 border border-red-500/20' : 'bg-brand/10 text-brand border border-brand/20'
              }`}>
                {j.urgency === 'urgent' ? 'PRIORITY_CRITICAL' : `LEVEL_${j.urgency.toUpperCase()}`}
              </span>
              <span className="text-3xl font-black text-ink tracking-tighter">{j.price}€</span>
            </div>
            
            <div className="space-y-4 md:space-y-6 mb-6 md:mb-10">
              <div className="flex gap-4">
                <div className="w-2.5 h-2.5 bg-neutral-800 rounded-full mt-1 flex-shrink-0"></div>
                <div>
                  <div className="text-[8px] text-muted uppercase font-black tracking-widest mb-1">Source</div>
                  <div className="text-sm font-bold text-ink truncate w-full">{j.pickup.address}</div>
                </div>
              </div>
              <div className="flex gap-4">
                <div className="w-2.5 h-2.5 bg-brand rounded-full mt-1 flex-shrink-0"></div>
                <div>
                  <div className="text-[8px] text-muted uppercase font-black tracking-widest mb-1">Target</div>
                  <div className="text-sm font-bold text-ink truncate w-full">{j.dropoff.address}</div>
                </div>
              </div>
            </div>

            <button
              onClick={() => handleAccept(j.id)}
              className="w-full bg-brand text-black font-black py-4 rounded-sm text-[10px] uppercase tracking-[0.2em] hover:bg-white transition-all shadow-lg active:scale-95"
            >
              Intercepter Mission
            </button>
          </div>
        ))
      )}
    </motion.div>
  );
}

function DeliveryCard({ delivery: d, role }: { delivery: Delivery; role: 'client' | 'driver' | 'buyer' }) {
  const [partnerProfile, setPartnerProfile] = useState<any>(null);
  const [showPickupPrompt, setShowPickupPrompt] = useState(false);
  const [pickupCodeInput, setPickupCodeInput] = useState('');
  const [photoProof, setPhotoProof] = useState<string | null>(null);
  const [isValidatingPhoto, setIsValidatingPhoto] = useState(false);
  const [photoProofValid, setPhotoProofValid] = useState(false);

  useEffect(() => {
    const partnerId = (role === 'client' || role === 'buyer') ? d.driverId : d.clientId;
    if (partnerId) {
      getDoc(doc(db, 'users', partnerId)).then(snap => {
        if (snap.exists()) setPartnerProfile(snap.data());
      });
    }
  }, [d.driverId, d.clientId, role]);

  const handleUpdateStatus = async (status: Delivery['status']) => {
    try {
      const updates: any = { 
        status, 
        updatedAt: serverTimestamp() 
      };

      if (status === 'picked_up') updates.pickedUpAt = serverTimestamp();
      if (status === 'delivered') updates.deliveredAt = serverTimestamp();
      if (status === 'completed') updates.completedAt = serverTimestamp();

      await updateDoc(doc(db, 'deliveries', d.id), updates);
      toast.success(`STATUS_UPDATED: ${status.toUpperCase()}`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `deliveries/${d.id}`);
    }
  };

  const handlePickupConfirm = () => {
    if (!photoProof) {
      toast.error('La photo du colis est obligatoire');
      return;
    }
    if (!photoProofValid) {
      toast.error('Attente de validation IA de la preuve photographique');
      return;
    }
    if (pickupCodeInput === d.pickupCode) {
      handleUpdateStatus('picked_up');
      setShowPickupPrompt(false);
      setPickupCodeInput('');
      setPhotoProof(null);
      setPhotoProofValid(false);
    } else {
      toast.error('CODE_ERREUR: Code d\'identification invalide');
    }
  };

  const handlePhotoCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setPhotoProof(URL.createObjectURL(file));
    setIsValidatingPhoto(true);
    setPhotoProofValid(false);
    
    try {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = async () => {
        const base64Str = (reader.result as string).split(',')[1];
        
        try {
          const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
          const response = await ai.models.generateContent({
            model: "gemini-3-flash-preview",
            contents: [
              { inlineData: { data: base64Str, mimeType: file.type } },
              "Analyser cette image. Y a-t-il clairement une personne (ou au minimum les mains/bras d'une personne) en train de tenir ou de manipuler un colis/carton/paquet ? Répondre strictement et uniquement avec ce format JSON : { \"valid\": boolean, \"reason\": \"Explication courte en français\" }"
            ],
            config: {
              responseMimeType: "application/json"
            }
          });
          
          const result = JSON.parse(response.text || '{}');
          if (result.valid) {
            setPhotoProofValid(true);
            toast.success("Validation IA réussie : Présence humaine et colis détectés", { duration: 4000 });
          } else {
            setPhotoProofValid(false);
            setPhotoProof(null);
            toast.error("Preuve refusée : " + (result.reason || "L'image ne contient pas une personne tenant un colis"), { duration: 6000 });
          }
        } catch (err) {
          console.error("Gemini Error:", err);
          toast.error("Erreur de l'analyse IA. Veuillez réessayer.");
          setPhotoProof(null);
        } finally {
          setIsValidatingPhoto(false);
        }
      };
    } catch (err) {
      setIsValidatingPhoto(false);
      toast.error("Erreur de traitement de l'image");
    }
  };

  const statusColors = {
    pending: 'bg-neutral-800 text-muted border-neutral-700',
    accepted: 'bg-blue-500/10 text-blue-400 border-blue-500/30',
    picked_up: 'bg-brand/10 text-brand border-brand/30',
    delivered: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30',
    completed: 'bg-green-500/10 text-green-400 border-green-500/30',
    cancelled: 'bg-red-500/10 text-red-500 border-red-500/30',
  };

  return (
    <div className="bg-panel border border-border p-5 md:p-8 rounded-2xl relative overflow-hidden">
      <div className={`absolute top-0 left-0 w-1 h-full ${d.status === 'pending' ? 'bg-muted' : 'bg-brand'}`}></div>
      
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 sm:gap-6 mb-6 md:mb-10">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 bg-card border border-border rounded flex items-center justify-center text-muted">
            <Package size={18} />
          </div>
          <div>
            <div className="text-xs font-black text-ink tracking-tight uppercase">Flux_{d.id.slice(-6).toUpperCase()}</div>
            <div className="text-[8px] text-muted font-bold uppercase tracking-widest">
              LANCÉ LE {d.createdAt ? format(d.createdAt.toDate(), 'd MMM HH:mm', { locale: fr }) : '...'}
            </div>
          </div>
        </div>

        {partnerProfile && (
          <div className="flex items-center gap-3 px-4 py-2 bg-surface border border-border rounded-lg">
            {partnerProfile.photoURL ? (
              <img src={partnerProfile.photoURL} alt="Partner" className="w-6 h-6 rounded-full object-cover" referrerPolicy="no-referrer" />
            ) : (
              <div className="w-6 h-6 rounded-full bg-card border border-border flex items-center justify-center text-[10px]">
                <UserIcon size={12} />
              </div>
            )}
            <div className="text-[10px]">
              <div className="font-bold text-muted uppercase tracking-tighter leading-none mb-0.5">
                {(role === 'client' || role === 'buyer') ? 'Livreur' : 'Client'}
              </div>
              <div className="font-black text-ink uppercase tracking-tight">{partnerProfile.displayName}</div>
            </div>
          </div>
        )}

        <div className="flex items-center gap-4">
          <span className={`px-3 py-1 border rounded text-[9px] font-black uppercase tracking-widest ${statusColors[d.status]}`}>
            {d.status === 'pending' ? 'EN_ATTENTE' : d.status.toUpperCase()}
          </span>
          <span className="text-2xl font-black text-ink">{d.price}€</span>
        </div>
      </div>

      <div className="mb-10">
        {['accepted', 'picked_up'].includes(d.status) && (
          <div className="h-[250px] mb-6">
            <TrackingMap 
              pickup={d.pickup} 
              dropoff={d.dropoff} 
              driverLocation={d.currentDriverLocation}
              className="h-full"
            />
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-10 p-6 bg-surface border border-border rounded-xl">
          <div className="space-y-6">
            <div className="flex gap-4">
              <div className="w-1.5 h-1.5 bg-neutral-800 rounded-full mt-1.5"></div>
              <div>
                <div className="text-[8px] text-muted uppercase font-black tracking-widest mb-1">Origine</div>
                <div className="text-xs text-ink font-bold tracking-tight">{d.pickup.address}</div>
              </div>
            </div>
            <div className="flex gap-4">
              <div className="w-1.5 h-1.5 bg-brand rounded-full mt-1.5"></div>
              <div>
                <div className="text-[8px] text-muted uppercase font-black tracking-widest mb-1">Destination</div>
                <div className="text-xs text-ink font-bold tracking-tight">{d.dropoff.address}</div>
              </div>
            </div>
          </div>
          
          {d.note && (
            <div className="border-l border-border pl-8">
              <div className="text-[8px] text-muted uppercase font-black tracking-[0.2em] mb-3 flex items-center gap-2">
                <AlertCircle size={10} /> Note_Data
              </div>
              <p className="text-xs text-muted font-medium italic leading-relaxed">"{d.note}"</p>
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-wrap gap-6 items-center border-t border-border pt-6">
          <div className="flex items-center gap-2">
            <Clock size={12} className="text-muted" />
            <span className="text-[9px] font-bold text-muted uppercase tracking-widest">Timeline:</span>
          </div>
          <div className="flex flex-wrap gap-4">
            <TimeTag label="INIT" time={d.createdAt} active />
            <TimeTag label="ACCEPT" time={d.acceptedAt} active={!!d.acceptedAt} />
            <TimeTag label="PICK" time={d.pickedUpAt} active={!!d.pickedUpAt} />
            <TimeTag label="DELIV" time={d.deliveredAt} active={!!d.deliveredAt} />
            <TimeTag label="RECV" time={d.completedAt} active={!!d.completedAt} />
          </div>
        </div>

        {(role === 'client' || role === 'buyer') && ['pending', 'accepted'].includes(d.status) && d.pickupCode && (
          <div className="mt-6 p-4 bg-black/50 border border-brand/30 rounded-lg flex items-center justify-between">
            <span className="text-[10px] font-black uppercase text-brand tracking-widest">Code Sécurité Ramassage</span>
            <span className="text-2xl font-black text-white tracking-[0.2em]">{d.pickupCode}</span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-3">
        {(role === 'client' || role === 'buyer') && d.status === 'delivered' && (
          <button 
            onClick={() => handleUpdateStatus('completed')}
            className="w-full sm:w-auto px-8 py-3 bg-brand text-black text-[10px] font-black uppercase tracking-widest rounded hover:bg-white transition-all shadow-[0_0_15px_rgba(251,191,36,0.3)]"
          >
            Confirmer la bonne réception
          </button>
        )}
        
        {role === 'driver' && d.status !== 'delivered' && d.status !== 'completed' && d.status !== 'cancelled' && (
          <>
            {d.status === 'accepted' && (
              !showPickupPrompt ? (
                <button 
                  onClick={() => setShowPickupPrompt(true)}
                  className="px-6 py-2.5 bg-brand text-black text-[10px] font-black uppercase tracking-widest rounded-sm hover:bg-white transition-all"
                >
                  Signaler Ramassage
                </button>
              ) : (
                <div className="flex flex-col gap-3 w-full border border-brand/50 rounded-lg p-4 bg-black/40 mt-4 mb-2">
                  <div className="flex items-center gap-4">
                    <label className={`relative shrink-0 flex flex-col items-center justify-center w-20 h-20 rounded border-2 border-dashed ${photoProof ? (photoProofValid ? 'border-green-500 bg-green-500/10' : 'border-brand bg-brand/10') : 'border-muted bg-surface'} cursor-pointer hover:border-white transition-colors overflow-hidden`}>
                      {isValidatingPhoto ? (
                        <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center">
                          <div className="w-5 h-5 border-2 border-brand border-t-transparent rounded-full animate-spin mb-1"></div>
                          <span className="text-[6px] font-bold text-brand uppercase tracking-widest text-center">Scan IA en cours</span>
                        </div>
                      ) : photoProof ? (
                        <img src={photoProof} alt="Proof" className="w-full h-full object-cover" />
                      ) : (
                        <div className="text-center flex flex-col items-center gap-1 opacity-50">
                          <Camera size={20} className="text-white" />
                          <span className="text-[7px] font-bold text-white uppercase tracking-widest">Photo</span>
                        </div>
                      )}
                      <input type="file" accept="image/*" capture="environment" className="hidden" onChange={handlePhotoCapture} disabled={isValidatingPhoto} />
                    </label>
                    <div className="flex-1 space-y-2">
                       <input
                        type="text"
                        maxLength={4}
                        placeholder="CODE (4 Chiffres)"
                        className="w-full bg-surface border border-brand/50 rounded px-3 py-3 text-sm font-black text-ink outline-none text-center tracking-[0.3em]"
                        value={pickupCodeInput}
                        onChange={(e) => setPickupCodeInput(e.target.value.replace(/\D/g, ''))}
                      />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={handlePickupConfirm}
                      disabled={isValidatingPhoto || !photoProofValid || pickupCodeInput.length !== 4}
                      className="flex-1 px-4 py-2.5 bg-brand text-black font-black text-[10px] uppercase rounded-sm hover:bg-white transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Valider Ramassage
                    </button>
                    <button
                      onClick={() => {
                        setShowPickupPrompt(false);
                        setPhotoProof(null);
                        setPhotoProofValid(false);
                        setPickupCodeInput('');
                      }}
                      className="px-4 py-2.5 bg-neutral-800 text-muted hover:text-white font-black text-[10px] uppercase rounded-sm hover:bg-neutral-700 transition-all border border-transparent"
                    >
                      Annuler
                    </button>
                  </div>
                </div>
              )
            )}
            {d.status === 'picked_up' && (
              <button 
                onClick={() => handleUpdateStatus('delivered')}
                className="px-6 py-2.5 bg-green-500 text-black text-[10px] font-black uppercase tracking-widest rounded-sm hover:bg-white transition-all"
              >
                Confirmer Livraison
              </button>
            )}
            <button 
              onClick={() => handleUpdateStatus('cancelled')}
              className="px-6 py-2.5 border border-border text-muted text-[10px] font-black uppercase tracking-widest rounded-sm hover:border-red-500 hover:text-red-500 transition-all"
            >
              Aband. Mission
            </button>
          </>
        )}

        {role === 'client' && d.status === 'pending' && (
          <button 
            onClick={() => handleUpdateStatus('cancelled')}
            className="px-6 py-2.5 border border-border text-muted text-[10px] font-black uppercase tracking-widest rounded-sm hover:border-red-500 hover:text-red-500 transition-all"
          >
            Interrompre Demande
          </button>
        )}
      </div>
    </div>
  );
}

function TimeTag({ label, time, active }: { label: string, time?: Timestamp, active: boolean }) {
  return (
    <div className={`flex flex-col gap-0.5 ${active ? 'opacity-100' : 'opacity-20'}`}>
      <span className="text-[7px] font-black uppercase tracking-widest text-muted">{label}</span>
      <span className="text-[9px] font-bold text-ink">
        {time ? format(time.toDate(), 'HH:mm') : '--:--'}
      </span>
    </div>
  );
}

function SettingsView() {
  const { profile, updateProfile } = useAuth();
  const [name, setName] = useState(profile?.displayName || '');
  const [photo, setPhoto] = useState(profile?.photoURL || '');
  const [saving, setSaving] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(
    'Notification' in window && Notification.permission === 'granted'
  );

  const avatars = [
    'https://api.dicebear.com/7.x/avataaars/svg?seed=Felix',
    'https://api.dicebear.com/7.x/avataaars/svg?seed=Aneka',
    'https://api.dicebear.com/7.x/avataaars/svg?seed=Jasper',
    'https://api.dicebear.com/7.x/avataaars/svg?seed=Sasha',
    'https://api.dicebear.com/7.x/avataaars/svg?seed=Bo',
  ];

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateProfile({ displayName: name, photoURL: photo });
      toast.success('PROFILE_SYNCED: Mise à jour terminée');
    } catch (e) {
      toast.error('Erreur lors de la mise à jour');
    } finally {
      setSaving(false);
    }
  };

  const requestNotificationPermission = async () => {
    if ('Notification' in window) {
      const permission = await Notification.requestPermission();
      setPushEnabled(permission === 'granted');
      if (permission === 'granted') {
        toast.success("Notifications système activées");
        new Notification('Système Opérationnel', { body: 'Les notifications sont activées pour Driver Connection.' });
      } else {
        toast.error("Notifications refusées par le navigateur");
      }
    } else {
      toast.error("Votre navigateur ne supporte pas les notifications système");
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-panel border border-border p-10 rounded-2xl shadow-2xl"
    >
      <h2 className="text-[10px] font-black uppercase tracking-[0.4em] text-muted mb-12">User_Config_Interface</h2>
      
      <form onSubmit={handleSave} className="space-y-10">
        <div className="flex flex-col md:flex-row gap-12">
          <div className="shrink-0 flex flex-col items-center gap-6">
            <div className="relative group">
              {photo ? (
                <img src={photo} alt="Preview" className="w-32 h-32 rounded-full border-2 border-brand object-cover" referrerPolicy="no-referrer" />
              ) : (
                <div className="w-32 h-32 rounded-full bg-card border-2 border-border border-dashed flex items-center justify-center text-muted">
                  <UserIcon size={40} />
                </div>
              )}
              <div className="absolute inset-0 bg-black/60 rounded-full opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer">
                <Camera size={24} className="text-white" />
              </div>
            </div>
            <div className="flex gap-2">
              {avatars.map(avatar => (
                <button
                  key={avatar}
                  type="button"
                  onClick={() => setPhoto(avatar)}
                  className={`w-8 h-8 rounded-full border-2 transition-all hover:scale-110 ${photo === avatar ? 'border-brand' : 'border-transparent'}`}
                >
                  <img src={avatar} alt="Avatar" className="w-full h-full rounded-full" referrerPolicy="no-referrer" />
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 space-y-8">
            <InputGroup 
              label="Indicatif d'Identité" 
              placeholder="Votre nom ou pseudonyme..." 
              value={name} 
              onChange={setName} 
            />
            <InputGroup 
              label="URL Matrice Photo" 
              placeholder="https://images.com/user..." 
              value={photo} 
              onChange={setPhoto} 
            />
          </div>
        </div>

        <div className="pt-10 flex flex-col sm:flex-row items-center gap-6 border-t border-border mt-10">
          <button
            disabled={saving}
            className="bg-brand text-black font-black px-12 py-4 rounded-sm text-[10px] uppercase tracking-[0.2em] hover:bg-white transition-all disabled:opacity-50"
          >
            {saving ? 'Synchronisation...' : 'Enregistrer Modifications'}
          </button>
          
          <button
            type="button"
            onClick={requestNotificationPermission}
            disabled={pushEnabled}
            className={`font-black px-8 py-4 rounded-sm text-[10px] uppercase tracking-[0.2em] transition-all border ${
              pushEnabled 
                ? 'bg-neutral-800 text-muted border-transparent cursor-not-allowed' 
                : 'bg-transparent text-brand border-brand hover:bg-brand/10'
            }`}
          >
            {pushEnabled ? 'Notifications Actives' : 'Activer Notifications Push'}
          </button>
        </div>
      </form>
    </motion.div>
  );
}

function DeliveryDetailView({ deliveryId, role, onBack }: { deliveryId: string; role: 'client' | 'driver' | 'buyer'; onBack: () => void }) {
  const [delivery, setDelivery] = useState<Delivery | null>(null);
  const [partner, setPartner] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'deliveries', deliveryId), async (docSnap) => {
      if (docSnap.exists()) {
        const d = { id: docSnap.id, ...docSnap.data() } as Delivery;
        setDelivery(d);
        
        const partnerId = (role === 'client' || role === 'buyer') ? d.driverId : d.clientId;
        if (partnerId) {
          const pSnap = await getDoc(doc(db, 'users', partnerId));
          if (pSnap.exists()) setPartner(pSnap.data());
        }
      }
      setLoading(false);
    });
    return unsub;
  }, [deliveryId, role]);

  if (loading) return <div className="text-center py-20 text-muted font-black uppercase tracking-widest animate-pulse">Chargement Données...</div>;
  if (!delivery) return <div className="text-center py-20 text-red-500 font-black uppercase tracking-widest">Traçage impossible / Mission Introuvable</div>;

  const statusColors = {
    pending: 'text-neutral-400 bg-neutral-800',
    accepted: 'text-blue-400 bg-blue-500/10 border-blue-500/30',
    picked_up: 'text-brand bg-brand/10 border-brand/30',
    delivered: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30',
    completed: 'text-green-400 bg-green-500/10 border-green-500/30',
    cancelled: 'text-red-500 bg-red-500/10 border-red-500/30',
  };

  return (
    <motion.div 
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="space-y-6"
    >
      <div className="flex items-center justify-between mb-8">
        <button onClick={onBack} className="flex items-center gap-2 text-[10px] text-muted hover:text-white font-black uppercase tracking-widest transition-colors">
          <ArrowLeft size={14} /> Retour Historique
        </button>
        <span className={`px-4 py-1.5 rounded-full text-[9px] font-black uppercase tracking-[0.2em] border border-transparent ${statusColors[delivery.status]}`}>
          Statut: {delivery.status}
        </span>
      </div>

      <div className="bg-panel border border-border p-5 md:p-8 rounded-2xl shadow-xl flex flex-col md:flex-row gap-6 md:gap-8 min-h-[400px]">
        <div className="flex-1 space-y-8">
          <div>
            <div className="text-[10px] font-black uppercase tracking-[0.4em] text-muted mb-4">Itinéraire_Data</div>
            <div className="space-y-6 relative before:absolute before:left-[11px] before:top-6 before:bottom-6 before:w-0.5 before:bg-border">
              <div className="flex gap-4 relative">
                <div className="w-6 h-6 rounded-full bg-surface border-2 border-muted flex flex-col items-center justify-center shrink-0 z-10">
                  <div className="w-1.5 h-1.5 rounded-full bg-muted"></div>
                </div>
                <div>
                  <div className="text-[9px] text-muted uppercase font-black tracking-widest mb-1">Point d'Extraction</div>
                  <div className="text-sm text-ink font-bold">{delivery.pickup.address}</div>
                </div>
              </div>
              <div className="flex gap-4 relative">
                <div className="w-6 h-6 rounded-full bg-brand/20 border-2 border-brand flex flex-col items-center justify-center shrink-0 z-10 shadow-[0_0_10px_rgba(251,191,36,0.3)]">
                  <MapPin size={10} className="text-brand" />
                </div>
                <div>
                  <div className="text-[9px] text-muted uppercase font-black tracking-widest mb-1">Cible de Livraison</div>
                  <div className="text-sm text-ink font-bold">{delivery.dropoff.address}</div>
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-border pt-6">
            <div className="text-[10px] font-black uppercase tracking-[0.4em] text-muted mb-4">Chronologie_Event</div>
            <div className="flex flex-wrap gap-4">
              <TimeTag label="INITIATION" time={delivery.createdAt} active />
              <TimeTag label="VERROUILLAGE" time={delivery.acceptedAt} active={!!delivery.acceptedAt} />
              <TimeTag label="RAMASSAGE" time={delivery.pickedUpAt} active={!!delivery.pickedUpAt} />
              <TimeTag label="ARRIVÉE" time={delivery.deliveredAt} active={!!delivery.deliveredAt} />
              <TimeTag label="RÉCEPTIONNÉ" time={delivery.completedAt} active={!!delivery.completedAt} />
            </div>
          </div>

          <div className="border-t border-border pt-6 flex justify-between items-center bg-black/30 p-4 rounded-xl border border-dashed">
            <div>
              <div className="text-[9px] text-muted uppercase font-black tracking-widest mb-1">Bourse / Contrat</div>
              <div className="text-xl font-black text-brand tracking-tight">{delivery.price.toFixed(2)} €</div>
            </div>
            <div className="text-right">
              <div className="text-[9px] text-muted uppercase font-black tracking-widest mb-1">Priorité</div>
              <div className="text-xs font-black text-ink uppercase tracking-[0.2em]">{delivery.urgency}</div>
            </div>
          </div>

          {delivery.note && (
             <div className="p-4 bg-surface border border-border border-l-brand border-l-4 rounded-r-lg">
               <div className="text-[9px] text-muted uppercase font-black tracking-widest mb-2 flex items-center gap-2">
                 <AlertCircle size={12} /> Notes OP
               </div>
               <p className="text-xs text-muted font-bold italic">{delivery.note}</p>
             </div>
          )}

          {(role === 'client' || role === 'buyer') && delivery.status === 'delivered' && (
            <div className="border-t border-border pt-6">
              <button 
                onClick={async () => {
                  try {
                    await updateDoc(doc(db, 'deliveries', delivery.id), {
                      status: 'completed',
                      completedAt: serverTimestamp(),
                      updatedAt: serverTimestamp()
                    });
                    toast.success('Réception confirmée avec succès !');
                  } catch (err) {
                    handleFirestoreError(err, OperationType.WRITE, `deliveries/${delivery.id}`);
                  }
                }}
                className="w-full flex items-center justify-center gap-3 py-4 bg-brand text-black text-[11px] font-black uppercase tracking-widest rounded hover:bg-white transition-all shadow-[0_0_20px_rgba(251,191,36,0.4)]"
              >
                <CheckCircle2 size={18} />
                Confirmer la bonne réception
              </button>
            </div>
          )}
        </div>

        <div className="w-full lg:w-[400px] flex flex-col gap-6 shrink-0">
          <div className="h-64 rounded-xl shadow-inner border border-border bg-black/50 overflow-hidden relative">
            <TrackingMap 
              pickup={delivery.pickup} 
              dropoff={delivery.dropoff} 
              driverLocation={delivery.currentDriverLocation} 
              className="h-full w-full opacity-80 mix-blend-screen"
            />
          </div>

          {partner && (
            <div className="bg-surface border border-border p-4 rounded-xl flex items-center gap-4">
               {partner.photoURL ? (
                 <img src={partner.photoURL} alt="Partner" className="w-12 h-12 rounded-full border border-brand object-cover" referrerPolicy="no-referrer" />
               ) : (
                 <div className="w-12 h-12 rounded-full bg-card border border-border flex items-center justify-center text-muted">
                   <UserIcon size={20} />
                 </div>
               )}
               <div>
                 <div className="text-[9px] text-muted uppercase font-black tracking-[0.2em] mb-1">
                   {(role === 'client' || role === 'buyer') ? 'Livreur Assigné' : 'Client Commanditaire'}
                 </div>
                 <div className="text-sm font-bold text-ink">{partner.displayName || 'Identity_Unknown'}</div>
               </div>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

function PinSetupScreen({ onComplete }: { onComplete: (pin: string) => void }) {
  const [pin, setPin] = useState('');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (pin.length === 4) {
      onComplete(pin);
      toast.success('Code de sécurité initialisé');
    } else {
      toast.error('Le code doit contenir 4 chiffres');
    }
  };

  return (
    <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-4 sm:p-8 relative overflow-hidden map-grid">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-panel border border-border p-8 md:p-12 rounded-2xl shadow-2xl relative max-w-md w-full text-center"
      >
        <Lock className="w-12 h-12 text-brand mx-auto mb-6" />
        <h2 className="text-xl font-extrabold mb-2 tracking-tighter text-ink">Sécurité du Compte</h2>
        <p className="text-muted text-xs font-bold uppercase tracking-widest mb-10">Veuillez définir un code PIN à 4 chiffres pour sécuriser l'accès à ce terminal.</p>
        
        <form onSubmit={handleCreate}>
          <input
            type="password"
            maxLength={4}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            className="w-full bg-surface border border-brand/50 rounded-lg px-4 py-6 text-3xl font-black text-ink outline-none text-center tracking-[0.5em] mb-8"
            placeholder="****"
            autoFocus
          />
          <button
            type="submit"
            disabled={pin.length !== 4}
            className="w-full bg-brand text-black font-black px-12 py-4 rounded-sm text-[10px] uppercase tracking-[0.2em] hover:bg-white transition-all disabled:opacity-50"
          >
            Verrouiller le profil
          </button>
        </form>
      </motion.div>
    </div>
  );
}

function PinUnlockScreen({ actualPin, onUnlock, logout }: { actualPin: string, onUnlock: () => void, logout: () => void }) {
  const [pin, setPin] = useState('');

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (pin === actualPin) {
      onUnlock();
      toast.success('Accès Autorisé');
    } else {
      setPin('');
      toast.error('Code d\'accès incorrect');
    }
  };

  return (
    <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-4 sm:p-8 relative overflow-hidden map-grid">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="bg-panel border border-border p-8 md:p-12 rounded-2xl shadow-2xl relative max-w-md w-full text-center"
      >
        <div className="absolute top-6 right-6 w-2 h-2 bg-red-500 rounded-full animate-pulse logo-glow"></div>
        <Lock className="w-12 h-12 text-neutral-600 mx-auto mb-6" />
        <h2 className="text-xl font-extrabold mb-2 tracking-tighter text-ink">Terminal Verrouillé</h2>
        <p className="text-muted text-xs font-bold uppercase tracking-widest mb-10">Authentification requise</p>
        
        <form onSubmit={handleUnlock}>
          <input
            type="password"
            maxLength={4}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            className="w-full bg-surface border border-border focus:border-brand rounded-lg px-4 py-6 text-3xl font-black text-ink outline-none text-center tracking-[0.5em] mb-8 transition-colors"
            placeholder="****"
            autoFocus
          />
          <button
            type="submit"
            disabled={pin.length !== 4}
            className="w-full bg-brand text-black font-black px-12 py-4 rounded-sm text-[10px] uppercase tracking-[0.2em] hover:bg-white transition-all disabled:opacity-50 mb-4"
          >
            Déverrouiller
          </button>
          <button
            type="button"
            onClick={logout}
            className="w-full border border-border text-muted font-black px-12 py-4 rounded-sm text-[10px] uppercase tracking-[0.2em] hover:bg-neutral-800 transition-all"
          >
            Déconnexion
          </button>
        </form>
      </motion.div>
    </div>
  );
}

