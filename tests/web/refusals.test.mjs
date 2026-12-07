// The page's three Chinese-mapping surfaces, pinned in Node (Task 40's sweep): the sentences
// each surface can actually receive from the core - makeOp's refusals, literalInfo's tails,
// propertyTable's read-only reasons, the port reasons of the commands, and the one
// applyEdits refusal a command's edits can draw out - each mapped, and the unreachable ones
// passing through as documented. The modules touch no DOM at import, so the maps are tested
// where they live.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reasonToChinese as inspectorZh } from '../../src/web/inspector.mjs';
import { reasonToChinese as statusbarZh } from '../../src/web/statusbar.mjs';
import { refusalZh as commandsZh } from '../../src/web/commands.mjs';
import { structuralRefusalZh as structuralZh, reasonToChinese as gesturesZh } from '../../src/web/gestures.mjs';

// The later-override sentence of makeOp, the same words on all three surfaces.
const LATER = (line, name, prop) => `a later statement (line ${line}) assigns ${name}.${prop} `
    + 'a value that is not a literal, so this edit could be overridden at run time';
const LATER_ZH = `第 ${806} 行的语句会在运行时由别的语句覆盖`;

test('the inspector maps the makeOp refusal sentences whole', () => {
    assert.equal(inspectorZh(LATER(806, 'UIFigure', 'Position')), LATER_ZH);
    assert.equal(
        inspectorZh('the method name PushButtonFcn already exists in the class; PushButtonFcn2 does not exist yet'),
        '方法名 PushButtonFcn 已存在于类中，可改用 PushButtonFcn2');
    assert.equal(
        inspectorZh('the file has no methods block to add the callback method to'),
        '文件里没有 methods 块，无法添加回调方法');
    assert.equal(
        inspectorZh('the class has no callback method and no close-request function, '
            + 'so the callback method has no place'),
        '类里既没有回调方法，也没有 CloseRequest 函数，回调方法无处放置');
    assert.equal(inspectorZh('the method name is a MATLAB keyword'), '方法名是 MATLAB 的关键字');
    assert.equal(inspectorZh('the method name is not a legal MATLAB identifier'),
        '方法名不是合法的 MATLAB 标识符');
    assert.equal(inspectorZh('the method name is empty'), '方法名为空');
    assert.equal(
        inspectorZh('the Position of One is written across continuation lines, '
            + 'so it must stand on one line before it can be edited'),
        '控件 One 的 Position 跨行书写，须写成一行后才能修改');
    assert.equal(
        inspectorZh('another pending edit splices the same creation line; apply or revert it first'),
        '同一创建行已有待应用的编辑，先应用或放弃后再修改');
});

test('the inspector maps the read-only reasons of the property table', () => {
    assert.equal(
        inspectorZh('a callback is added with the Add callback button, which writes '
            + 'the binding line and an empty method; it is not edited here'),
        '回调通过「添加回调」按钮添加，它写入绑定行和一个空方法；不能在此编辑');
    assert.equal(
        inspectorZh('the control is placed by a grid, and editing the grid is not part of version 1'),
        '此控件由网格布局放置，网格的行列不能在此编辑');
    assert.equal(
        inspectorZh('the tab group places its tabs: R2021b refuses a Position on a tab, and the file writes none'),
        '选项卡的位置由选项卡组决定，文件不给选项卡写 Position 行');
    assert.equal(
        inspectorZh('the source names an image file on disk; the page does not serve the file, '
            + 'so the line is read-only'),
        '图像来源是磁盘上的图像文件，页面不读取文件内容，因此该行只读');
    assert.equal(
        inspectorZh('the value is a two-number vector, and the page edits one number per row, '
            + 'so the line is read-only'),
        '该值是两个数的向量，页面每行只编辑一个数，因此该行只读');
    assert.equal(
        inspectorZh('the value is a datetime, and the page does not write datetime literals, '
            + 'so the line is read-only'),
        '该值是 datetime，页面不写 datetime 字面量，因此该行只读');
    assert.equal(
        inspectorZh('the data is a matrix or a cell of values, and the page does not edit a table '
            + 'array, so the line is read-only'),
        '该数据是矩阵或由值组成的单元数组，页面不编辑 table 数组，因此该行只读');
    assert.equal(inspectorZh('the value is not a literal, so it is read-only'), '值不是字面量，因此该行只读');
});

test("the inspector maps literalInfo's tails under the 值不是字面量 sentence", () => {
    assert.equal(inspectorZh('the value is not a literal: the value is a variable'),
        '值不是字面量：它是一个变量');
    assert.equal(inspectorZh('the value is not a literal: the value is a function call'),
        '值不是字面量：它是一个函数调用');
    assert.equal(inspectorZh('the value is not a literal: the string is not closed'),
        '值不是字面量：字符串没有闭合');
    assert.equal(inspectorZh('the value is not a literal: the matrix holds something that is not a number'),
        '值不是字面量：矩阵里有不是数字的内容');
    assert.equal(inspectorZh('the value is not a literal: the rows of the matrix have different lengths'),
        '值不是字面量：矩阵各行的长度不一致');
    assert.equal(inspectorZh('the value is not a literal: the value is not text'),
        '值不是字面量：值不是文本');
    // A tail the table does not hold passes through after the colon.
    assert.equal(inspectorZh('the value is not a literal: something new'),
        '值不是字面量：something new');
});

test('the inspector keeps its empty answer and its fallbacks', () => {
    assert.equal(inspectorZh(''), '');
    assert.equal(inspectorZh('an edit the page never makes'), 'an edit the page never makes');
    assert.equal(inspectorZh('this is not one of setProperty, setPosition or addCallback'),
        '无法保存该修改');
});

test('the status bar maps the later-override sentence and keeps its refusals', () => {
    assert.equal(statusbarZh(LATER(806, 'UIFigure', 'Position')), LATER_ZH);
    assert.equal(statusbarZh('the position must be four finite numbers'), '不是有效数字');
    assert.equal(statusbarZh('the width would be under the minimum of 10 by 10 pixels'),
        '控件不能小于 10×10 像素');
    // the continuation-line Position refusal (the horizontal review's finding): the X/Y/W/H
    // commit can reach it on a control whose Position spans `...` continuation lines
    assert.equal(
        statusbarZh('the Position of One is written across continuation lines, '
            + 'so it must stand on one line before it can be edited'),
        '控件 One 的 Position 跨行书写，须写成一行后才能修改');
    assert.equal(statusbarZh(''), '');
    // The unreachable pass through as documented: grid-placed and no-Position-line cannot
    // reach a field the canMove and positionOf checks gate.
    assert.equal(statusbarZh('the control A is placed by a grid, so it has no position of its own'),
        'the control A is placed by a grid, so it has no position of its own');
    assert.equal(statusbarZh('the control A has no Position line'), 'the control A has no Position line');
});

// The local container's Position refusal of Task 5, on both field mappers' nets: no page path
// can hand it to a mapper today (canMove gates every setPosition entry before any applyEdit),
// the entries are the belt a future gate regression must not slip past - the same pattern as
// the status bar's four-finite-numbers entry above.
test('the local container Position refusal maps on both field mappers', () => {
    const reason = 'the control $modeA is a local container, so its Position cannot be edited';
    assert.equal(inspectorZh(reason), '局部容器 $modeA 的位置不能在此修改');
    assert.equal(statusbarZh(reason), '局部容器 $modeA 的位置不能在此修改');
});

// The callback planner's local refusal (the fix round's third finding): unlike the Position
// entry above, this one DOES reach the page - the Add callback button's applyEdit hands the
// planner's reason to the inspector mapper, so the entry is live, not a belt.
test('the local container callback refusal maps on the inspector', () => {
    assert.equal(
        inspectorZh('the control $innerBtn is a local container, so it cannot gain a callback'),
        '局部容器 $innerBtn 不能添加回调');
});

// The auto-placement sentences of slice A (Task 6), whole on the inspector's net, the
// Position sentence on the status bar's too, and the Task-5 read-only note passing
// through the inspector as it is (it is already Chinese).
test('the auto-placement sentences map whole', () => {
    assert.equal(
        inspectorZh('the control One is auto-placed by MATLAB, so the file has no Layout line to edit'),
        '控件 One 由 MATLAB 自动放置，没有可编辑的 Layout 行');
    const position = 'the control One is auto-placed by MATLAB, so its Position cannot be edited';
    assert.equal(inspectorZh(position), '控件 One 由 MATLAB 自动放置，位置不能在此修改');
    assert.equal(statusbarZh(position), '控件 One 由 MATLAB 自动放置，位置不能在此修改');
    assert.equal(inspectorZh('MATLAB 自动放置，文件中没有 Layout 行'),
        'MATLAB 自动放置，文件中没有 Layout 行');
    // the '$' name rides the same mappings: (\S+) is the name group, as for the local
    // container's entries - a (\w+)-style pattern regression would survive the One
    // assertions above and must die here
    assert.equal(
        inspectorZh('the control $autoA is auto-placed by MATLAB, so the file has no Layout line to edit'),
        '控件 $autoA 由 MATLAB 自动放置，没有可编辑的 Layout 行');
    const dollarPosition = 'the control $autoA is auto-placed by MATLAB, so its Position cannot be edited';
    assert.equal(statusbarZh(dollarPosition), '控件 $autoA 由 MATLAB 自动放置，位置不能在此修改');
});

test('the commands map the port reasons, the applyEdits sentence, and default to Chinese', () => {
    assert.equal(commandsZh('the selected controls are in different parents'), '所选控件不在同一个父控件中');
    assert.equal(commandsZh('a selected control is placed by a grid'), '此控件由网格布局放置');
    assert.equal(commandsZh('at least three controls are needed to distribute'), '等间距至少需要三个控件');
    assert.equal(commandsZh('one selected control spans both outer edges'),
        '一个选中控件同时占据两端，无法等间距分布');
    assert.equal(commandsZh('no control is selected'), '没有选中控件');
    assert.equal(commandsZh('a selected control is not on the canvas'), '所选控件不在画布上');
    assert.equal(commandsZh(LATER(806, 'UIFigure', 'Position')), LATER_ZH);
    // the continuation-line Position refusal (the cross-review's finding 4): an align or a
    // distribute of a selection holding a canMove-checked control whose Position spans `...`
    // lines reaches makeSetPosition's edited tail - the same words the other three tables map
    assert.equal(
        commandsZh('the Position of One is written across continuation lines, '
            + 'so it must stand on one line before it can be edited'),
        '控件 One 的 Position 跨行书写，须写成一行后才能修改');
    // A reason that can never reach the command says the default, in Chinese.
    assert.equal(commandsZh('a reason nothing produces'), '无法执行该命令');
    assert.equal(commandsZh(''), '无法执行该命令');
});

test('the shared-line refusal maps on every surface that can speak it', () => {
    // The multi-statement-lines slice (ruling Q3): the refusal of an edit of a prop that
    // shares its line with another statement, the continuation family's wording, paired
    // with its zh mapping in every table that can speak it.
    const sentence = 'the Layout.Row of Btn shares its line with another statement, '
        + 'so it must stand on its own line before it can be edited';
    const zh = '控件 Btn 的 Layout.Row 与其他语句同行，须独占一行后才能修改';
    assert.equal(inspectorZh(sentence), zh);
    assert.equal(statusbarZh(sentence), zh);
    assert.equal(commandsZh(sentence), zh);
});


test('the structural shared-line refusals map on the table that speaks them', () => {
    // The cross-review fix round (ruling C1): the delete and the rename of a control whose
    // line carries a neighbor statement refuse with the shared-line family's verbs, and the
    // structural table maps both tails. The edit-tail tables (inspector, status bar,
    // commands) cannot speak a structural reason, so the family's deleted and renamed tails
    // belong to structuralRefusalZh alone.
    const deleted = 'the control Btn shares its line with another statement, '
        + 'so it must stand on its own line before it can be deleted';
    const renamed = 'the control Lbl shares its line with another statement, '
        + 'so it must stand on its own line before it can be renamed';
    assert.equal(structuralZh(deleted), '控件 Btn 与其他语句同行，须独占一行后才能删除');
    assert.equal(structuralZh(renamed), '控件 Lbl 与其他语句同行，须独占一行后才能重命名');
});

test('the reparented shared-line refusal maps on the structural table', () => {
    // The cursor round-2 fix (ruling C2): the reparent joins the family - a control whose
    // block line carries a neighbor statement refuses the reparent, the family's
    // reparented tail, and the structural table maps it beside the delete and rename tails.
    const sentence = 'the control Lbl shares its line with another statement, '
        + 'so it must stand on its own line before it can be reparented';
    assert.equal(structuralZh(sentence), '控件 Lbl 与其他语句同行，须独占一行后才能重挂');
});

test('the factory refusal pairs map whole on every surface that can speak them', () => {
    // The factory-DISPLAY slice (ruling Q6): the derived-only sentence and the internal
    // sentence, each mapped word for word on the inspector, the status bar and the
    // commands; the internal sentence also through the structural table and the gestures'
    // general reason mapper, whose add/place arm can reach it.
    const derived = 'the property RowHeight of row is derived from factory method makeRow, '
        + 'so it has no direct call-site assignment to edit';
    const internal = 'the control $factory@543$sectionCaption$cap belongs to the factory call '
        + 'at line 543, so it cannot be edited as a standalone control';
    const derivedZh = '属性 RowHeight 来自工厂方法 makeRow，控件 row 没有可直接编辑的调用处赋值';
    const internalZh = '控件 $factory@543$sectionCaption$cap 属于第 543 行的工厂调用，'
        + '不能作为独立控件编辑';
    for (const zh of [inspectorZh, statusbarZh, commandsZh]) {
        assert.equal(zh(derived), derivedZh);
        assert.equal(zh(internal), internalZh);
    }
    assert.equal(structuralZh(internal), internalZh);
    assert.equal(gesturesZh(internal), internalZh);
});
