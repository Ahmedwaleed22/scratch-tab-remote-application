import { mountChat } from './app/chat.js';
import type { ChatSession } from './app/chat.js';
import { createGit } from './api/git.js';
import { createDirectories } from './api/directories.js';
import { createFiles } from './api/files.js';
import { fileTarget } from './links.js';
import type { ChatContext, Remote, Drafts } from './types.js';

const drafts: Drafts = new Map();

export default function activate(remote: Remote): void {
  let activeContext: ChatContext | undefined;
  remote.files?.registerOpener(request => {
    if (!activeContext || request.projectId !== activeContext.projectId) return null;
    const href = `/api/chats/${encodeURIComponent(activeContext.chatId)}/ide-open?scratch=1&path=${encodeURIComponent(request.path)}`;
    return fileTarget(href, location.origin, activeContext.chatId, request.cwd)?.ide ?? null;
  });
  let session: ChatSession | null;
  let chatOwners = 0;
  let projectId: string | undefined;
  // The sidebar survives keyed chat remounts; its scope owns final cleanup.
  remote.ui.register(remote.slots.sidebarHeaderActions, () => () => {
    activeContext = undefined;
    session?.();
    session = null;
  });
  remote.ui.register(remote.slots.chatHeaderActions, (_host, context) => {
    if (!context.chatId || !context.projectId || projectId !== context.projectId) {
      session?.();
      session = null;
    }
    activeContext =
      context.chatId && context.projectId
        ? { ...context, chatId: context.chatId, projectId: context.projectId }
        : undefined;
    if (!context.chatId || !context.projectId) return;
    projectId = context.projectId;
    if (session)
      session.setContext({ ...context, projectId: context.projectId, chatId: context.chatId });
    else
      session = mountChat({
        context: { ...context, projectId: context.projectId, chatId: context.chatId },
        drafts,
        files: createFiles(remote.backend, context.projectId),
        directories: createDirectories(remote.backend, context.projectId),
        git: createGit(remote.backend, context.projectId),
        canLaunchIde: target => target.hasDefaultEditor === true,
        launchIde: target => {
          if (target.hasDefaultEditor) window.open(target.ide, '_blank', 'noopener,noreferrer');
        },
      });
    const ownerSession = session;
    chatOwners++;
    return () => {
      chatOwners--;
      if (chatOwners === 0 && session === ownerSession) ownerSession.suspend();
    };
  });
}
