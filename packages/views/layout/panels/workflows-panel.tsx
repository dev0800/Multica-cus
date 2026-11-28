"use client";

import { ListChecks, SlidersHorizontal } from "@multica/ui/icons";
import { useWorkspacePaths } from "@multica/core/paths";
import { PanelBody, PanelLink, PanelList, PanelSection } from "../panel-nav";

export function WorkflowsPanel() {
  const p = useWorkspacePaths();
  return (
    <PanelBody>
      <PanelSection label="工作流">
        <PanelList>
          <PanelLink
            href={`${p.workflows()}?tab=runs`}
            icon={<ListChecks />}
            label="运行"
            active={false}
          />
          <PanelLink
            href={`${p.workflows()}?tab=manage`}
            icon={<SlidersHorizontal />}
            label="管理"
            active={false}
          />
        </PanelList>
      </PanelSection>
    </PanelBody>
  );
}
