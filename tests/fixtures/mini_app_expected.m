function expected = mini_app_expected()
%MINI_APP_EXPECTED  The counts that the fixture mini_app.m must have.
%
%   The fixture and the test read the numbers from here, so that a change
%   in one of them is a change in the other as well.
%
%   expected = mini_app_expected() returns a struct with these fields:
%
%     controlCount     the number of controls the fixture creates.
%     controlNames     the names of those controls, in file order.
%     controlTypes     the kinds of those controls, in file order.
%     controlParents   the parents of those controls, in file order.
%     methodCount      the number of methods the fixture holds, the
%                      callback of the private methods block.
%     methodNames      the names of those methods.
%     unownedCount     the number of statements inside createComponents that
%                      the tool does not own: the splash statement and the
%                      value that is not a literal.
%     unownedKinds     the kinds of those statements.
%     axesLabelCount   the number of axes labels in the fixture.
%     axesLabelKinds   the kinds of those labels.
%     problemCount     the number of notes the reader has to report.
%     problemKinds     the kinds of those notes.
%     propCount        the number of properties that are assigned in the
%                      fixture.
%     callbackCount    the number of callback bindings in the fixture.
%     gridPlacedCount  the number of controls that a grid places.
%     kindCount        the number of different kinds of control among the
%                      controls of the fixture.
%     kinds            the ten kinds of control that the fixture holds, the
%                      figure, the grid and the tab group apart.

expected = struct();

expected.controlCount = 14;
expected.controlNames = {'UIFigure', 'GridLayout', 'TabGroup', 'InfoPanel', ...
    'Tab1', 'Tab2', 'TagLabel', 'StartButton', 'NotesArea', 'Axes', ...
    'NameEdit', 'TypeDrop', 'CheckBox', 'ListBox'};
expected.controlTypes = {'uifigure', 'uigridlayout', 'uitabgroup', 'uipanel', ...
    'uitab', 'uitab', 'uilabel', 'uibutton', 'uitextarea', 'uiaxes', ...
    'uieditfield', 'uidropdown', 'uicheckbox', 'uilistbox'};
expected.controlParents = {'', 'UIFigure', 'GridLayout', 'GridLayout', ...
    'TabGroup', 'TabGroup', 'GridLayout', 'Tab1', 'Tab1', 'Tab1', ...
    'Tab1', 'Tab1', 'Tab1', 'Tab1'};

expected.methodCount = 1;
expected.methodNames = {'StartButtonButtonPushedFcn'};

expected.unownedCount = 2;
expected.unownedKinds = {'notLiteral', 'statement'};

expected.axesLabelCount = 1;
expected.axesLabelKinds = {'title'};

expected.problemCount = 1;
expected.problemKinds = {'repeatedAssignment'};

expected.propCount = 26;
expected.callbackCount = 1;
expected.gridPlacedCount = 3;

expected.kindCount = 13;
expected.kinds = {'uilabel', 'uibutton', 'uitextarea', 'uiaxes', ...
    'uieditfield', 'uidropdown', 'uitab', 'uicheckbox', 'uipanel', ...
    'uilistbox'};

end
