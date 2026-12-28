module TraceProgram exposing (insertions)

{-| Finds where tracer calls go in a program, so that it reports each line as it runs and each name it binds.

The calls are written into the program's text by bin/trace-program.js, and none of them adds a line.
Each body (of a function, a lambda, an `if` branch, a `case` branch or a `let`) gets
`let _ = worldsTraceLine 12 in` in front of it, which keeps a tail call in tail position, so Elm still turns
a function that calls itself into a loop. Each name a function, lambda or pattern binds is reported in front of
the body with `worldsTraceVars`, and each `let` value is wrapped in `worldsTraceVar`.

-}

import Elm.Parser
import Elm.Processing
import Elm.Syntax.Declaration exposing (Declaration(..))
import Elm.Syntax.Expression exposing (Expression(..), Function, LetDeclaration(..))
import Elm.Syntax.Node as Node exposing (Node(..))
import Elm.Syntax.Pattern exposing (Pattern(..))
import Json.Encode as Encode


{-| An insertion at a place in the text. With `after`, it goes straight after the last token before that place,
so that a body on the next line keeps its column. With `splitLet`, the body is a `let` whose definitions start on a
later line, and the insertion has to be dropped if it would land on the line of the `let`, because Elm needs those
definitions to the right of the `let`.
-}
type alias Insertion =
    { row : Int
    , column : Int
    , after : Bool
    , splitLet : Bool
    , text : String
    }


insertions : String -> Result String String
insertions source =
    case Elm.Parser.parse source of
        Err _ ->
            Err "The program could not be parsed."

        Ok raw ->
            Elm.Processing.process Elm.Processing.init raw
                |> .declarations
                |> List.concatMap declaration
                |> Encode.list encode
                |> Encode.encode 0
                |> Ok


encode : Insertion -> Encode.Value
encode insertion =
    Encode.object
        [ ( "row", Encode.int insertion.row )
        , ( "column", Encode.int insertion.column )
        , ( "after", Encode.bool insertion.after )
        , ( "splitLet", Encode.bool insertion.splitLet )
        , ( "text", Encode.string insertion.text )
        ]


declaration : Node Declaration -> List Insertion
declaration (Node _ value) =
    case value of
        FunctionDeclaration function_ ->
            functionInsertions function_

        _ ->
            []


{-| A function's body runs again on each call, so it always reports its line.
The runner's own helpers start with "worlds", and aren't traced.
-}
functionInsertions : Function -> List Insertion
functionInsertions function_ =
    let
        implementation =
            Node.value function_.declaration

        name =
            Node.value implementation.name

        row =
            (Node.range implementation.name).start.row
    in
    if String.startsWith "worlds" name then
        []

    else
        body Nothing [ ( row, List.concatMap names implementation.arguments ) ] implementation.expression


{-| The insertions for a body, and for everything in it.
`marked` is the line already reported just before this body runs, if there is one, and the body doesn't report
it again. `bound` lists the names that are new in the body, with the line that bound them.
-}
body : Maybe Int -> List ( Int, List String ) -> Node Expression -> List Insertion
body marked bound ((Node range value) as node) =
    let
        row =
            range.start.row

        groups =
            List.filter (\( _, list ) -> not (List.isEmpty list)) bound

        -- A `let` does nothing on its own line, so only its definitions and its body report theirs.
        isLet =
            case value of
                LetExpression _ ->
                    True

                _ ->
                    False

        reportLine =
            if marked == Just row || isLet then
                ""

            else
                "let _ = worldsTraceLine " ++ String.fromInt row ++ " in "

        -- A name bound on the body's own line is reported after the line starts, and one from an earlier line before it.
        ( sameRow, earlier ) =
            List.partition (\( groupRow, _ ) -> groupRow == row) groups

        text =
            String.concat (List.map vars earlier) ++ reportLine ++ String.concat (List.map vars sameRow)
    in
    (if text == "" then
        []

     else
        [ { row = row, column = range.start.column, after = True, splitLet = splitLet value row, text = " " ++ text } ]
    )
        ++ expression
            (if isLet then
                Maybe.withDefault 0 marked

             else
                row
            )
            node


vars : ( Int, List String ) -> String
vars ( row, list ) =
    "let _ = worldsTraceVars "
        ++ String.fromInt row
        ++ " [ "
        ++ String.join ", " (List.map (\name -> "( \"" ++ name ++ "\", Debug.toString " ++ name ++ " )") list)
        ++ " ] in "


splitLet : Expression -> Int -> Bool
splitLet value row =
    case value of
        LetExpression block ->
            case block.declarations of
                (Node first _) :: _ ->
                    first.start.row > row

                [] ->
                    False

        _ ->
            False


{-| The insertions inside an expression. `marked` is the line that was reported last when it runs.
-}
expression : Int -> Node Expression -> List Insertion
expression marked (Node _ value) =
    let
        all =
            List.concatMap (expression marked)
    in
    case value of
        Application list ->
            all list

        OperatorApplication _ _ left right ->
            all [ left, right ]

        IfBlock condition yes no ->
            expression marked condition ++ body (Just marked) [] yes ++ body (Just marked) [] no

        Negation inner ->
            expression marked inner

        TupledExpression list ->
            all list

        ParenthesizedExpression inner ->
            expression marked inner

        LetExpression block ->
            letBlock marked block

        CaseExpression block ->
            expression marked block.expression
                ++ List.concatMap
                    (\( pattern, branch ) -> body (Just marked) [ ( (Node.range pattern).start.row, names pattern ) ] branch)
                    block.cases

        LambdaExpression lambda ->
            body (Just marked)
                [ ( lambdaRow lambda, List.concatMap names lambda.args ) ]
                lambda.expression

        RecordExpr setters ->
            all (List.map (\(Node _ ( _, setter )) -> setter) setters)

        ListExpr list ->
            all list

        RecordAccess record _ ->
            expression marked record

        RecordUpdateExpression _ setters ->
            all (List.map (\(Node _ ( _, setter )) -> setter) setters)

        _ ->
            []


lambdaRow : Elm.Syntax.Expression.Lambda -> Int
lambdaRow lambda =
    case lambda.args of
        first :: _ ->
            (Node.range first).start.row

        [] ->
            (Node.range lambda.expression).start.row


{-| A `let` reports each value it defines as it is set, and each name its patterns bind before its body.
A function it defines is traced like a top-level one.
-}
letBlock : Int -> Elm.Syntax.Expression.LetBlock -> List Insertion
letBlock marked block =
    let
        definition (Node _ value) =
            case value of
                LetFunction function_ ->
                    let
                        implementation =
                            Node.value function_.declaration
                    in
                    if List.isEmpty implementation.arguments then
                        letValue marked (Node.value implementation.name) (Node.range implementation.name).start.row implementation.expression

                    else
                        functionInsertions function_

                LetDestructuring _ inner ->
                    body (Just marked) [] inner

        destructured (Node _ value) =
            case value of
                LetDestructuring pattern _ ->
                    [ ( (Node.range pattern).start.row, names pattern ) ]

                LetFunction _ ->
                    []
    in
    List.concatMap definition block.declarations
        ++ body (Just marked) (List.concatMap destructured block.declarations) block.expression


{-| `total = countDown 3` becomes `total = worldsTraceVar 20 "total" (let _ = worldsTraceLine 20 in countDown 3)`.
-}
letValue : Int -> String -> Int -> Node Expression -> List Insertion
letValue marked name row ((Node range value) as node) =
    let
        open =
            " worldsTraceVar " ++ String.fromInt row ++ " \"" ++ name ++ "\" ("

        start =
            { row = range.start.row, column = range.start.column, after = True, splitLet = splitLet value range.start.row, text = open }

        close =
            { row = range.end.row, column = range.end.column, after = False, splitLet = False, text = ")" }
    in
    if splitLet value row then
        -- The `let` starts on the line of the name, and its definitions on the lines below, so nothing can go in front of it.
        body (Just marked) [] node

    else
        case body (Just marked) [] node of
            [] ->
                [ start, close ]

            first :: rest ->
                if first.row == range.start.row && first.column == range.start.column then
                    { start | text = open ++ String.dropLeft 1 first.text } :: close :: rest

                else
                    start :: close :: first :: rest


names : Node Pattern -> List String
names (Node _ pattern) =
    case pattern of
        VarPattern name ->
            [ name ]

        TuplePattern list ->
            List.concatMap names list

        RecordPattern fields ->
            List.map Node.value fields

        UnConsPattern head tail ->
            names head ++ names tail

        ListPattern list ->
            List.concatMap names list

        NamedPattern _ list ->
            List.concatMap names list

        AsPattern inner (Node _ name) ->
            names inner ++ [ name ]

        ParenthesizedPattern inner ->
            names inner

        _ ->
            []
