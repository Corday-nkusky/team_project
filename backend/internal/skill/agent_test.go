package skill

import (
	"github.com/Corday-nkusky/team_project/backend/internal/store"
	"strings"
	"testing"
)

func TestSelectAgentRespectsBindingsApplicabilityAndRole(t *testing.T) {
	a := store.Agent{Role: "物理实验教师", Skills: []int64{2, 3, 4}}
	configs := []store.Skill{{ID: 1, Enabled: true, Name: "别的技能", Kind: "solve_hint", AppliesWhen: "*"},
		{ID: 2, Enabled: false, Name: "已停用", Kind: "solve_hint", AppliesWhen: "*"},
		{ID: 3, Enabled: true, Name: "实验", Kind: "solve_hint", AppliesWhen: "采样", Instruction: "提示步骤"},
		{ID: 4, Enabled: true, Name: "其他", Kind: "solve_hint", AppliesWhen: "编程"}}
	active, system := SelectAgent(a, configs, "采样应做什么")
	if active.ID != 3 || !strings.Contains(system, a.Role) || !strings.Contains(system, "提示步骤") {
		t.Fatal("TA1.2 skill or role")
	}
	active, system = SelectAgent(store.Agent{Skills: []int64{2}}, configs, "采样")
	if active.Enabled || !strings.Contains(system, "助教") {
		t.Fatal("unbound or disabled skill")
	}
	a.Skills = []int64{3}
	configs[2].AppliesWhen = ""
	_, system = SelectAgent(a, configs, "与编程无关")
	if strings.Contains(system, "提示步骤") {
		t.Fatal("condition mismatch")
	}
	configs = []store.Skill{{ID: 7, Name: "晚", Kind: "solve_hint", Enabled: true, AppliesWhen: "*"}, {ID: 5, Name: "早", Kind: "solve_hint", Enabled: true, AppliesWhen: "*"}}
	active, _ = SelectAgent(store.Agent{Skills: []int64{7, 5}}, configs, "任意问题")
	if active.ID != 5 {
		t.Fatal("TA1.2 deterministic tie", active.ID)
	}
}
