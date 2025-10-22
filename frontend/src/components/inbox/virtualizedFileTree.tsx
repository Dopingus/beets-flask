import { Settings, SquareChartGanttIcon } from "lucide-react";
import { useState, useMemo, useCallback } from "react";
import {
    Alert,
    AlertTitle,
    Box,
    BoxProps,
    Checkbox,
    DialogContent,
    IconButton,
    styled,
    Typography,
    useTheme,
} from "@mui/material";
import { Link } from "@tanstack/react-router";
import { FixedSizeList as List } from "react-window";
import AutoSizer from "react-virtualized-auto-sizer";

import {
    InboxFolderFrontendConfig,
    useInboxFolderConfig,
    useInboxFolderFrontendConfig,
} from "@/api/config";
import { Archive, File, Folder } from "@/pythonTypes";

import { useFolderSelectionContext } from "./folderSelectionContext";
import { ActionButtonSettings } from "./settings/actionButtonSettings";
import { GridTemplateSettings } from "./settings/gridTemplateSettings";

import { Dialog } from "../common/dialogs";

/* ------------------------------ Types --------------------------------- */

interface VirtualizedTreeItem {
    type: "folder" | "archive" | "file";
    data: Folder | Archive | File;
    level: number;
    isVisible: boolean;
    key: string;
}

/* ------------------------------ Grid wrapper ------------------------------ */

type GridWrapperProps = {
    config: InboxFolderFrontendConfig["gridTemplateColumns"];
};

export const VirtualizedGridWrapper = styled(Box)<GridWrapperProps>(({ theme, config }) => ({
    display: "grid",
    // Construct order of columns from config
    // Default should be "[selector] auto [tree] 1fr [chip] auto [actions] auto",
    gridTemplateColumns: config.map((col) => `[${col.name}] ${col.size}`).join(" "),
    width: "100%",
    columnGap: theme.spacing(1.5),
    // Fill columns even if content is given in other order
    gridAutoFlow: "column dense",
    // Add zebra striping
    "> div:nth-of-type(odd)": {
        background: `linear-gradient(
            90deg,
            rgba(0, 0, 0, 0.01) 0%,
            rgba(0, 0, 0, 0.2) 50%,
            rgba(0, 0, 0, 0.01) 100%
        )`,
    },

    ...Object.fromEntries(
        config.map((col) => [
            `.${col.name}`,
            {
                display: col.hidden ? "none" : undefined,
                gridColumn: col.name,
            },
        ])
    ),
}));

const VirtualizedGridRow = styled(Box)(({ theme }) => ({
    display: "grid",
    gridColumn: "1 / -1",
    gridTemplateColumns: "subgrid",
    gridAutoFlow: "column dense",
    alignItems: "center",
    paddingInline: theme.spacing(0.5),
}));

/* ---------------------------- Virtualized Tree Item ---------------------------- */

const ICON_SIZE = 20;
const ITEM_HEIGHT = 40; // Fixed height for virtualization

interface VirtualizedTreeItemProps {
    index: number;
    style: React.CSSProperties;
    data: {
        items: VirtualizedTreeItem[];
        config: InboxFolderFrontendConfig["gridTemplateColumns"];
        onToggle: (key: string) => void;
        openStates: Record<string, boolean>;
    };
}

const VirtualizedTreeItemComponent: React.FC<VirtualizedTreeItemProps> = ({ index, style, data }) => {
    const { items, config, onToggle, openStates } = data;
    const item = items[index];
    const { isSelected, toggleSelect } = useFolderSelectionContext();

    if (!item.isVisible) return null;

    const handleToggle = useCallback(() => {
        if (item.type === "folder") {
            onToggle(item.key);
        }
    }, [item.key, onToggle]);

    if (item.type === "file") {
        return (
            <VirtualizedGridRow style={style}>
                <FileName file={item.data as File} level={item.level} />
            </VirtualizedGridRow>
        );
    }

    const isArchive = item.type === "archive";
    const isAlbum = !isArchive && (item.data as Folder).is_album;
    const isOpen = openStates[item.key] || false;

    return (
        <VirtualizedGridRow
            style={style}
            sx={(theme) => ({
                borderRadius: 1,
                position: "relative",
                "&:hover, &[data-contextmenu='true']": {
                    background: `linear-gradient(
                        to right,
                        ${theme.palette.secondary.muted} 0%,
                        transparent 100%
                    ) !important`,
                },
                "&[data-selected='true']": {
                    backgroundColor: theme.palette.action.selected + " !important",
                },
            })}
            data-selected={isSelected(item.data as Folder | Archive)}
            onClick={() => toggleSelect(item.data as Folder | Archive)}
        >
            {/* Current status of the folder */}
            <Chips folder={item.data as Folder | Archive} />

            {/* Folder name and collapsable */}
            <FolderTreeRow
                folder={item.data as Folder | Archive}
                isOpen={isOpen}
                setIsOpen={item.type === "folder" ? handleToggle : undefined}
                level={item.level}
            />

            {/* Selector */}
            <Checkbox
                className="selector"
                size="medium"
                checked={isSelected(item.data as Folder | Archive)}
                style={{ padding: 0 }}
                color="secondary"
            />

            {/* Link to subpage */}
            <Link
                to="/inbox/folder/$path/$hash"
                params={{
                    path: (item.data as Folder | Archive).full_path,
                    hash: (item.data as Folder | Archive).hash
                }}
                className="actions"
                preload="intent"
                style={{
                    textDecoration: "none",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "flex-end",
                }}
                onClick={(e) => {
                    e.stopPropagation();
                }}
            >
                <IconButton>
                    <SquareChartGanttIcon size={16} />
                </IconButton>
            </Link>
        </VirtualizedGridRow>
    );
};

/* ---------------------------- Main Virtualized Component ---------------------------- */

interface VirtualizedFileTreeProps {
    folder: Folder;
    config: InboxFolderFrontendConfig["gridTemplateColumns"];
}

export const VirtualizedFileTree: React.FC<VirtualizedFileTreeProps> = ({ folder, config }) => {
    const [openStates, setOpenStates] = useState<Record<string, boolean>>(() => {
        // Initialize open states - open folders that contain subfolders
        const initial: Record<string, boolean> = {};
        const initializeOpenStates = (f: Folder, level = 0) => {
            if (level > 5) return; // Limit depth for performance

            const hasSubFolders = f.children.some(child => child.type === "directory");
            initial[f.hash] = hasSubFolders;

            f.children.forEach(child => {
                if (child.type === "directory") {
                    initializeOpenStates(child as Folder, level + 1);
                }
            });
        };
        initializeOpenStates(folder);
        return initial;
    });

    // Flatten tree structure for virtualization
    const flatItems = useMemo(() => {
        const items: VirtualizedTreeItem[] = [];

        const flattenTree = (f: Folder, level = 0, parentKey = "") => {
            if (level > 5) return; // Limit depth for performance

            // Add current folder
            items.push({
                type: "folder",
                data: f,
                level,
                isVisible: true,
                key: f.hash,
            });

            // Add children if parent is open
            if (openStates[f.hash]) {
                // Add directories and archives first
                f.children.forEach(child => {
                    if (child.type === "directory") {
                        flattenTree(child as Folder, level + 1, f.hash);
                    } else if (child.type === "archive") {
                        items.push({
                            type: "archive",
                            data: child,
                            level: level + 1,
                            isVisible: true,
                            key: child.hash,
                        });
                    }
                });

                // Add files last
                f.children.forEach(child => {
                    if (child.type === "file") {
                        items.push({
                            type: "file",
                            data: child,
                            level: level + 1,
                            isVisible: true,
                            key: child.full_path,
                        });
                    }
                });
            }
        };

        flattenTree(folder);
        return items;
    }, [folder, openStates]);

    const handleToggle = useCallback((key: string) => {
        setOpenStates(prev => ({
            ...prev,
            [key]: !prev[key]
        }));
    }, []);

    const itemData = useMemo(() => ({
        items: flatItems,
        config,
        onToggle: handleToggle,
        openStates,
    }), [flatItems, config, handleToggle, openStates]);

    return (
        <Box sx={{ height: "600px", width: "100%" }}>
            <AutoSizer>
                {({ height, width }) => (
                    <List
                        height={height}
                        width={width}
                        itemCount={flatItems.length}
                        itemSize={ITEM_HEIGHT}
                        itemData={itemData}
                    >
                        {VirtualizedTreeItemComponent}
                    </List>
                )}
            </AutoSizer>
        </Box>
    );
};

/* ---------------------------- Reused Components ---------------------------- */

// Reuse the existing FolderTreeRow, FileName, and Chips components
export { FolderTreeRow, FileName, Chips } from "./fileTree";

/* ---------------------------- Header ---------------------------- */

export function VirtualizedInboxGridHeader({
    inboxFolderConfig,
}: {
    inboxFolderConfig: ReturnType<typeof useInboxFolderConfig>;
}) {
    const theme = useTheme();
    const [open, setOpen] = useState(false);
    const [checked, setChecked] = useState(false);
    const { nSelected, deselectAll } = useFolderSelectionContext();
    const {
        gridTemplateColumns,
        setGridTemplateColumns,
        actionButtons,
        setActionButtons,
    } = useInboxFolderFrontendConfig(inboxFolderConfig.path);

    return (
        <VirtualizedGridRow>
            <Checkbox
                color="secondary"
                indeterminate={nSelected > 0}
                className="selector"
                sx={{
                    margin: 0,
                    padding: 0,
                }}
                checked={checked}
                onChange={() => {
                    deselectAll();
                    setChecked(false);
                }}
                disabled={nSelected === 0}
            />
            <Box className="tree" sx={{ display: "flex", alignItems: "center" }}>
                <Typography
                    fontSize={12}
                    variant="body2"
                    sx={{ color: "text.secondary" }}
                >
                    {nSelected} folder{nSelected > 1 ? "s" : null} selected
                </Typography>
            </Box>

            <Box
                className="actions"
                sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "flex-end",
                }}
            >
                <IconButton
                    onClick={() => setOpen(true)}
                    sx={{
                        color: "text.secondary",
                    }}
                >
                    <Settings size={16} />
                </IconButton>
                <Dialog
                    open={open}
                    onClose={() => setOpen(false)}
                    title={`${inboxFolderConfig.name} settings`}
                    title_icon={<Settings size={theme.iconSize.xl} />}
                    color="secondary"
                >
                    <DialogContent
                        sx={{ display: "flex", flexDirection: "column", gap: 2 }}
                    >
                        <Alert
                            severity="info"
                            sx={{
                                width: "min-content",
                                minWidth: "100%",
                            }}
                        >
                            <AlertTitle>Settings are not persistent</AlertTitle>
                            <Box sx={{ minWidth: "100%" }}>
                                At the moment, all settings are only applied to the
                                current browser and are saved in local storage. We might
                                add persistent settings in the future.
                            </Box>
                        </Alert>
                        <GridTemplateSettings
                            gridTemplateColumns={gridTemplateColumns}
                            setGridTemplateColumns={setGridTemplateColumns}
                        />
                        <ActionButtonSettings
                            actionButtons={actionButtons}
                            setActionButtons={setActionButtons}
                        />
                    </DialogContent>
                </Dialog>
            </Box>
        </VirtualizedGridRow>
    );
}