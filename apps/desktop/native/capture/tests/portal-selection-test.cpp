#include "portal-selection-state.h"
#include <cassert>
#include <string>

int main() {
    using Result = PortalSelectionState::Result;
    const std::string request = "/org/freedesktop/portal/desktop/request/1_42/";
    const std::string session = "/org/freedesktop/portal/desktop/session/1_42/";
    {
        PortalSelectionState state(":1.42");
        state.request("CreateSession", "obs1", "", "session1");
        state.request("Start", "obs2", session + "wrong", "");
        state.response(request + "obs2", 1);
        state.response("/org/freedesktop/portal/desktop/request/1_99/obs1", 1);
        assert(state.result() == Result::Waiting);
        state.response(request + "obs1", 0);
        state.request("SelectSources", "obs3", session + "session1", "");
        state.response(request + "obs3", 0);
        state.request("Start", "obs4", session + "session1", "");
        state.response(request + "obs4", 1);
        assert(state.result() == Result::Cancelled);
    }
    {
        PortalSelectionState state(":1.42");
        state.request("CreateSession", "obs5", "", "session2");
        state.request("CreateSession", "obs6", "", "unrelated");
        state.response(request + "obs6", 1);
        assert(state.result() == Result::Waiting);
        state.response(request + "obs5", 2);
        assert(state.result() == Result::Failed);
    }
    {
        PortalSelectionState state(":1.42");
        state.request("CreateSession", "obs7", "", "session3");
        state.response(request + "obs7", 0);
        state.response(request + "obs7", 1); // stale duplicate
        state.request("Start", "obs8", session + "session3", "");
        state.response(request + "obs8", 0);
        assert(state.result() == Result::Waiting);
    }
    {
        PortalSelectionState state(":1.42");
        state.request("CreateSession", "create", "", "active");
        state.response(request + "create", 0);
        state.request("Start", "start", session + "active", "");
        state.response(request + "unrelated", 0, 2, "wrong", 999);
        assert(state.nodeId() == 0);
        assert(state.source() == PortalSelectionState::Source::Unknown);
        state.response(request + "start", 0, 2, "org.example.Game", 42);
        assert(state.nodeId() == 42);
        assert(state.source() == PortalSelectionState::Source::Window);
        assert(state.appId() == "org.example.Game");
        state.sessionClosed(session + "old");
        assert(!state.closed());
        state.sessionClosed(session + "active");
        assert(state.closed());
    }
    {
        PortalSelectionState state(":1.42");
        state.request("CreateSession", "create", "", "monitor");
        state.response(request + "create", 0);
        state.request("Start", "start", session + "monitor", "");
        state.response(request + "start", 0, 1, "ignored", 42);
        assert(state.nodeId() == 0);
        assert(state.source() == PortalSelectionState::Source::Monitor);
        assert(state.appId().empty());
    }
}
