import { useEffect, useRef } from "react";
import { EDIT_HOST_PARAM } from "@/libs/hostRoutes";

/**
 * Opens the edit dialog for the host named in ?edit=<name> once the page's list has loaded
 * (Import sends the user here), then drops the parameter so a reload doesn't reopen it.
 */
export function useEditFromQuery(isLoaded: boolean, openEdit: (name: string) => void): void {
    const openEditRef = useRef(openEdit);
    useEffect(() => { openEditRef.current = openEdit; });

    useEffect(() => {
        if (!isLoaded) return;
        const name = new URLSearchParams(window.location.search).get(EDIT_HOST_PARAM);
        if (!name) return;
        window.history.replaceState(null, "", window.location.pathname);
        openEditRef.current(name);
    }, [isLoaded]);
}
