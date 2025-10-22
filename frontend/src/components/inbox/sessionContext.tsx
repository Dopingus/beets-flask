import { createContext, useContext, ReactNode, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { bulkSessionsQueryOptions } from "@/api/session";
import { Archive, Folder, SerializedSessionState } from "@/pythonTypes";

interface SessionContextType {
    getSession: (folder: Folder | Archive) => SerializedSessionState | null;
    getSessions: (folders: (Folder | Archive)[]) => (SerializedSessionState | null)[];
    isLoading: boolean;
}

const SessionContext = createContext<SessionContextType | null>(null);

interface SessionProviderProps {
    children: ReactNode;
    folders: (Folder | Archive)[];
}

export function SessionProvider({ children, folders }: SessionProviderProps) {
    // Create identifiers for bulk query
    const identifiers = useMemo(() =>
        folders.map((folder) => ({
            folderHash: folder.hash,
            folderPath: folder.full_path,
        })),
        [folders]
    );

    const { data: sessions, isLoading } = useQuery(
        bulkSessionsQueryOptions(identifiers)
    );

    const getSession = useMemo(() => {
        return (folder: Folder | Archive): SerializedSessionState | null => {
            const index = folders.findIndex(
                (f) => f.hash === folder.hash && f.full_path === folder.full_path
            );
            return sessions?.[index] || null;
        };
    }, [folders, sessions]);

    const getSessions = useMemo(() => {
        return (queryFolders: (Folder | Archive)[]): (SerializedSessionState | null)[] => {
            return queryFolders.map((folder) => {
                const index = folders.findIndex(
                    (f) => f.hash === folder.hash && f.full_path === folder.full_path
                );
                return sessions?.[index] || null;
            });
        };
    }, [folders, sessions]);

    const contextValue: SessionContextType = useMemo(() => ({
        getSession,
        getSessions,
        isLoading,
    }), [getSession, getSessions, isLoading]);

    return (
        <SessionContext.Provider value={contextValue}>
            {children}
        </SessionContext.Provider>
    );
}

export function useSessionContext() {
    const context = useContext(SessionContext);
    if (!context) {
        throw new Error("useSessionContext must be used within a SessionProvider");
    }
    return context;
}