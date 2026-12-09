import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppProvider } from './contexts/AppContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { CallProvider } from './contexts/CallContext';
import { AiTalkPage } from './pages/AiTalkPage';
import { ArchivePage } from './pages/ArchivePage';
import { AudioRoomsPage } from './pages/AudioRoomsPage';
import { AuthPage } from './pages/AuthPage';
import { FriendsPage } from './pages/FriendsPage';
import { GroupsPage } from './pages/GroupsPage';
import { HomeFeedPage } from './pages/HomeFeedPage';
import { LiveStudioPage } from './pages/LiveStudioPage';
import { MarketplacePage } from './pages/MarketplacePage';
import { MemoriesPage } from './pages/MemoriesPage';
import { MessagesPage } from './pages/MessagesPage';
import { MonetizationPage } from './pages/MonetizationPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { PagesDirectoryPage } from './pages/PagesDirectoryPage';
import { ProfilePage } from './pages/ProfilePage';
import { ReelsPage } from './pages/ReelsPage';
import { RoomsPage } from './pages/RoomsPage';
import { SavedPage } from './pages/SavedPage';
import { SearchPage } from './pages/SearchPage';
import { SettingsPage } from './pages/SettingsPage';
import { WatchPage } from './pages/WatchPage';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { authReady, firebaseUser, profile, profileError, retryProfileInit, logout } = useAuth();

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F0F2F5] dark:bg-[#18191A]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-14 h-14 rounded-full bg-[#0866FF] text-white flex items-center justify-center font-extrabold text-3xl animate-pulse">
            b
          </div>
          <p className="text-sm font-semibold text-[#65676B] dark:text-[#B0B3B8]">
            Loading Banglabook...
          </p>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <Navigate to="/login" replace />;
  }

  if (!profile && profileError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F0F2F5] dark:bg-[#18191A] p-4">
        <div className="max-w-md w-full bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-lg p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-[#0866FF] text-white flex items-center justify-center font-extrabold text-2xl mx-auto">
            b
          </div>
          <h1 className="text-lg font-extrabold text-[#050505] dark:text-[#E4E6EB]">
            Firestore Connection Unavailable
          </h1>
          <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">
            Signed in as {firebaseUser.email}, but Cloud Firestore could not be reached. Please verify your Firebase Firestore database configuration and rules.
          </p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void retryProfileInit()}
              className="px-4 py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-sm font-semibold"
            >
              Retry Connection
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="px-4 py-2 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] text-sm font-semibold text-[#050505] dark:text-[#E4E6EB]"
            >
              Log Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <AppShell>
      <ErrorBoundary>{children}</ErrorBoundary>
    </AppShell>
  );
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { authReady, firebaseUser } = useAuth();
  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F0F2F5] dark:bg-[#18191A]">
        <div className="w-12 h-12 rounded-full bg-[#0866FF] text-white flex items-center justify-center font-extrabold text-2xl animate-pulse">
          b
        </div>
      </div>
    );
  }
  if (firebaseUser) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppProvider>
          <CallProvider>
            <BrowserRouter>
              <Routes>
              <Route
                path="/login"
                element={
                  <PublicOnlyRoute>
                    <AuthPage initialMode="login" />
                  </PublicOnlyRoute>
                }
              />
              <Route
                path="/register"
                element={
                  <PublicOnlyRoute>
                    <AuthPage initialMode="register" />
                  </PublicOnlyRoute>
                }
              />
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <HomeFeedPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/friends"
                element={
                  <ProtectedRoute>
                    <FriendsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/watch"
                element={
                  <ProtectedRoute>
                    <WatchPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/reels"
                element={
                  <ProtectedRoute>
                    <ReelsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/reels/:videoId"
                element={
                  <ProtectedRoute>
                    <ReelsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/marketplace"
                element={
                  <ProtectedRoute>
                    <MarketplacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/marketplace/:listingId"
                element={
                  <ProtectedRoute>
                    <MarketplacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/groups"
                element={
                  <ProtectedRoute>
                    <GroupsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/groups/:groupId"
                element={
                  <ProtectedRoute>
                    <GroupsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/search"
                element={
                  <ProtectedRoute>
                    <SearchPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/pages"
                element={
                  <ProtectedRoute>
                    <PagesDirectoryPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/pages/:pageId"
                element={
                  <ProtectedRoute>
                    <PagesDirectoryPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/saved"
                element={
                  <ProtectedRoute>
                    <SavedPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/memories"
                element={
                  <ProtectedRoute>
                    <MemoriesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/profile/:uid"
                element={
                  <ProtectedRoute>
                    <ProfilePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/messages"
                element={
                  <ProtectedRoute>
                    <MessagesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/notifications"
                element={
                  <ProtectedRoute>
                    <NotificationsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings"
                element={
                  <ProtectedRoute>
                    <SettingsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings/verified"
                element={
                  <ProtectedRoute>
                    <SettingsPage initialSection="verified" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin"
                element={
                  <ProtectedRoute>
                    <SettingsPage initialSection="admin" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/live"
                element={
                  <ProtectedRoute>
                    <LiveStudioPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/live/:streamId"
                element={
                  <ProtectedRoute>
                    <LiveStudioPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/rooms"
                element={
                  <ProtectedRoute>
                    <RoomsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/rooms/:roomId"
                element={
                  <ProtectedRoute>
                    <RoomsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/audio-rooms"
                element={
                  <ProtectedRoute>
                    <AudioRoomsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/audio-rooms/:roomId"
                element={
                  <ProtectedRoute>
                    <AudioRoomsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/ai-talk"
                element={
                  <ProtectedRoute>
                    <AiTalkPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/archive"
                element={
                  <ProtectedRoute>
                    <ArchivePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/monetization"
                element={
                  <ProtectedRoute>
                    <MonetizationPage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
          </CallProvider>
        </AppProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
